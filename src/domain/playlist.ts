import { z } from "zod";

export const PLAYLIST_COLLECTION_VERSION = 1 as const;

/** Longest playlist name, in UTF-16 code units (what `string.length` counts). */
export const PLAYLIST_NAME_MAX_LENGTH = 80;
/** Most songs one playlist may hold (the song list has about 150; repeats are allowed). */
export const PLAYLIST_MAX_SONGS = 500;

export const PLAYLIST_NAME_ERROR = `名前は1〜${PLAYLIST_NAME_MAX_LENGTH}文字で入力してください。`;
export const PLAYLIST_FULL_ERROR = `1つのプレイリストに入れられるのは${PLAYLIST_MAX_SONGS}曲までです。`;

const PlaylistItemSchema = z.object({
  songId: z.string().min(1),
  addedAt: z.string().min(1),
});

const PlaylistSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(PLAYLIST_NAME_MAX_LENGTH),
  items: z.array(PlaylistItemSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

const PlaylistCollectionSchema = z.object({
  version: z.literal(PLAYLIST_COLLECTION_VERSION),
  playlists: z.array(PlaylistSchema),
});

export type PlaylistItem = z.infer<typeof PlaylistItemSchema>;
export type Playlist = z.infer<typeof PlaylistSchema>;
export type PlaylistCollection = z.infer<typeof PlaylistCollectionSchema>;

/**
 * Names one entry of a playlist. The same song can be in a playlist more than once,
 * so the song alone is not enough; the time it was added tells the copies apart.
 * (A position number is not used: it points at another song once the list changes.)
 */
export type PlaylistItemRef = Pick<PlaylistItem, "songId" | "addedAt">;

export function isSamePlaylistItem(item: PlaylistItemRef, ref: PlaylistItemRef) {
  return item.songId === ref.songId && item.addedAt === ref.addedAt;
}

export function createEmptyPlaylistCollection(): PlaylistCollection {
  return {
    version: PLAYLIST_COLLECTION_VERSION,
    playlists: [],
  };
}

export function normalizePlaylistName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > PLAYLIST_NAME_MAX_LENGTH) {
    throw new Error(PLAYLIST_NAME_ERROR);
  }
  return trimmed;
}

/** Cuts a name to the longest length allowed, without splitting a character such as an emoji. */
export function truncatePlaylistName(name: string, maxLength = PLAYLIST_NAME_MAX_LENGTH): string {
  if (name.length <= maxLength) {
    return name.trimEnd();
  }
  // every character is at least one code unit, so no more than `maxLength` of them can fit;
  // cutting there first keeps a huge (damaged) stored name from taking seconds to shorten
  const characters = Array.from(name).slice(0, Math.max(0, maxLength));
  let result = characters.join("");
  while (result.length > maxLength && characters.length > 0) {
    characters.pop();
    result = characters.join("");
  }
  return result.trimEnd();
}

export function parsePlaylistCollection(input: unknown): PlaylistCollection {
  return PlaylistCollectionSchema.parse(input);
}

export function parsePlaylist(input: unknown): Playlist {
  return PlaylistSchema.parse(input);
}

export type StoredPlaylistsReading = {
  collection: PlaylistCollection;
  /** True when something stored could not be kept as it was (dropped, repaired, or unreadable). */
  lossy: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/**
 * Reads one stored playlist, keeping what can be kept: a bad song entry is dropped on its own,
 * and a name that is too long is cut. Returns null only when the playlist has no usable id.
 */
function salvagePlaylist(input: unknown, fallbackTime: string): Playlist | null {
  const strict = PlaylistSchema.safeParse(input);
  if (strict.success) {
    return strict.data;
  }
  if (!isRecord(input)) {
    return null;
  }
  const id = nonEmptyString(input.id);
  if (!id) {
    return null;
  }
  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  const name = truncatePlaylistName(rawName) || "名前のないプレイリスト";
  const rawItems = Array.isArray(input.items) ? input.items : [];
  const items: PlaylistItem[] = [];
  for (const rawItem of rawItems) {
    const item = PlaylistItemSchema.safeParse(rawItem);
    if (item.success) {
      items.push(item.data);
    }
  }
  const createdAt = nonEmptyString(input.createdAt) ?? nonEmptyString(input.updatedAt) ?? fallbackTime;
  const updatedAt = nonEmptyString(input.updatedAt) ?? createdAt;
  return { id, name, items: items.slice(0, PLAYLIST_MAX_SONGS), createdAt, updatedAt };
}

/**
 * Reads the stored playlists one by one. A playlist (or one song in it) that does not pass the
 * check is dropped on its own, instead of the whole collection being thrown away.
 */
export function readStoredPlaylists(raw: string | null, fallbackTime: string): StoredPlaylistsReading {
  if (raw === null || raw === "") {
    return { collection: createEmptyPlaylistCollection(), lossy: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { collection: createEmptyPlaylistCollection(), lossy: true };
  }
  const strict = PlaylistCollectionSchema.safeParse(parsed);
  if (strict.success) {
    return { collection: strict.data, lossy: false };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.playlists)) {
    return { collection: createEmptyPlaylistCollection(), lossy: true };
  }
  const playlists: Playlist[] = [];
  const seenIds = new Set<string>();
  for (const entry of parsed.playlists) {
    const playlist = salvagePlaylist(entry, fallbackTime);
    if (!playlist || seenIds.has(playlist.id)) {
      continue;
    }
    seenIds.add(playlist.id);
    playlists.push(playlist);
  }
  // Anything that did not pass the strict check (another version, a dropped or repaired entry)
  // counts as lossy, so the original text is kept aside before it is ever overwritten.
  return { collection: { version: PLAYLIST_COLLECTION_VERSION, playlists }, lossy: true };
}

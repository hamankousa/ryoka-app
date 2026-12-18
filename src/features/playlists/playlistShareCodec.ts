import { dump, load } from "js-yaml";

import {
  Playlist,
  PLAYLIST_MAX_SONGS,
  PLAYLIST_NAME_MAX_LENGTH,
  normalizePlaylistName,
  truncatePlaylistName,
} from "../../domain/playlist";
import {
  PlaylistShareV1,
  PLAYLIST_SHARE_MAX_TEXT_LENGTH,
  PLAYLIST_SHARE_SCHEMA_V1,
  safeParsePlaylistShareV1,
} from "../../domain/playlistShare";

export const SHARE_TEXT_UNREADABLE_ERROR =
  "共有された文字を読み取れませんでした。送られてきた文字を、最初から最後までそのまま貼り付けてください。";

export function encodePlaylistToYaml(
  playlist: Playlist,
  exportedAt: string = new Date().toISOString()
) {
  const payload: PlaylistShareV1 = {
    schema: PLAYLIST_SHARE_SCHEMA_V1,
    name: normalizePlaylistName(playlist.name),
    songIds: playlist.items.map((item) => item.songId),
    exportedAt,
  };

  return dump(payload);
}

/** Says, in words the person can act on, why a share text was not accepted. */
function describeShareProblem(input: unknown): string {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return SHARE_TEXT_UNREADABLE_ERROR;
  }
  const fields = input as Record<string, unknown>;
  if (fields.schema !== PLAYLIST_SHARE_SCHEMA_V1) {
    return "このアプリのプレイリストを共有した文字ではないようです。";
  }
  if (!Array.isArray(fields.songIds) || fields.songIds.length === 0) {
    return "共有された文字に曲が1つも入っていません。";
  }
  if (fields.songIds.length > PLAYLIST_MAX_SONGS) {
    return `曲が多すぎるため取り込めません（1つのプレイリストに${PLAYLIST_MAX_SONGS}曲まで）。`;
  }
  if (typeof fields.name !== "string" || fields.name.trim().length === 0 || fields.name.length > PLAYLIST_NAME_MAX_LENGTH) {
    return `プレイリストの名前が正しくありません（1〜${PLAYLIST_NAME_MAX_LENGTH}文字）。`;
  }
  return "共有された文字の形式が正しくありません。";
}

/** Reads a shared playlist. Every error it throws has a message meant for the person. */
export function decodePlaylistFromYaml(input: string): PlaylistShareV1 {
  if (input.length > PLAYLIST_SHARE_MAX_TEXT_LENGTH) {
    throw new Error("共有された文字が長すぎるため取り込めません。");
  }
  let parsed: unknown;
  try {
    parsed = load(input);
  } catch {
    throw new Error(SHARE_TEXT_UNREADABLE_ERROR);
  }
  const result = safeParsePlaylistShareV1(parsed);
  if (!result.success) {
    throw new Error(describeShareProblem(parsed));
  }
  return result.data;
}

/**
 * Picks a name not used yet: "通学", then "通学 (2)", "通学 (3)" and so on. The base is cut when
 * needed, so the name with its number still fits the length limit.
 */
export function resolveImportedPlaylistName(name: string, existingNames: string[]) {
  const normalizedName = normalizePlaylistName(name);
  const occupied = new Set(existingNames.map((item) => item.trim()));
  if (!occupied.has(normalizedName)) {
    return normalizedName;
  }
  for (let number = 2; ; number += 1) {
    const suffix = ` (${number})`;
    const base = truncatePlaylistName(normalizedName, PLAYLIST_NAME_MAX_LENGTH - suffix.length);
    const candidate = `${base}${suffix}`;
    if (!occupied.has(candidate)) {
      return candidate;
    }
  }
}

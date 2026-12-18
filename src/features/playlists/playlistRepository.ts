import {
  createEmptyPlaylistCollection,
  isSamePlaylistItem,
  normalizePlaylistName,
  parsePlaylist,
  Playlist,
  PlaylistCollection,
  PlaylistItemRef,
  PLAYLIST_FULL_ERROR,
  PLAYLIST_MAX_SONGS,
  readStoredPlaylists,
} from "../../domain/playlist";
import { resolveImportedPlaylistName } from "./playlistShareCodec";

const PLAYLIST_COLLECTION_KEY = "playlist_collection_v1";
/** Where the stored text is kept aside (one key per time) before damaged data is overwritten. */
export const PLAYLIST_BACKUP_KEY_PREFIX = "playlist_collection_v1_backup_";

export const PLAYLIST_LOAD_ERROR =
  "プレイリストを読み込めませんでした。アプリを開き直してから、もう一度試してください。";
export const PLAYLIST_SAVE_ERROR = "プレイリストを保存できませんでした。もう一度試してください。";
export const PLAYLIST_NOT_FOUND_ERROR = "プレイリストが見つかりません。";
export const PLAYLIST_ITEM_NOT_FOUND_ERROR = "この曲はもうプレイリストにありません。";

type StorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

type CreatePlaylistRepositoryOptions = {
  storage?: StorageLike;
  now?: () => string;
  idFactory?: () => string;
};

function getStorage(): StorageLike {
  return require("@react-native-async-storage/async-storage").default as StorageLike;
}

function createPlaylistId() {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `pl-${Date.now().toString(36)}-${randomPart}`;
}

function clonePlaylist(playlist: Playlist): Playlist {
  return {
    ...playlist,
    items: playlist.items.map((item) => ({ ...item })),
  };
}

function cloneCollection(collection: PlaylistCollection): PlaylistCollection {
  return {
    version: collection.version,
    playlists: collection.playlists.map((playlist) => clonePlaylist(playlist)),
  };
}

function normalizeSongId(songId: string) {
  const trimmed = songId.trim();
  if (!trimmed) {
    throw new Error("曲が指定されていません。");
  }
  return trimmed;
}

/**
 * The time a song was added, made different for each entry of one import: entries are told apart
 * by song and time added, so two copies of a song with the same time could not be (taking out
 * the third row would take out the first).
 */
function addedAtForImport(timestamp: string, index: number) {
  const time = Date.parse(timestamp);
  if (Number.isFinite(time)) {
    return new Date(time + index).toISOString();
  }
  return index === 0 ? timestamp : `${timestamp}#${index}`;
}

function sortByUpdatedAtDesc(playlists: Playlist[]) {
  return [...playlists].sort((left, right) => {
    const leftTime = new Date(left.updatedAt).getTime();
    const rightTime = new Date(right.updatedAt).getTime();
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    return right.updatedAt.localeCompare(left.updatedAt);
  });
}

export class InMemoryPlaylistStorage implements StorageLike {
  private map = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.map.has(key) ? this.map.get(key) ?? null : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }

  keys(): string[] {
    return [...this.map.keys()];
  }
}

type Listener = () => void;

export function createPlaylistRepository(options: CreatePlaylistRepositoryOptions = {}) {
  let storageRef: StorageLike | null = options.storage ?? null;
  const now = options.now ?? (() => new Date().toISOString());
  const idFactory = options.idFactory ?? createPlaylistId;
  let collection: PlaylistCollection = createEmptyPlaylistCollection();
  let loaded = false;
  // Everyone asking before the first read finishes waits for the same read, so nobody
  // works on (and then saves) the empty list that exists before it.
  let loadPromise: Promise<void> | null = null;
  // The stored text, when it could not be read as it was: written to a backup key before the
  // first save overwrites it, so a damaged or newer-format list is never lost outright.
  let rawToBackUp: string | null = null;
  // Saves run one after another, each writing the newest list.
  let writeChain: Promise<void> = Promise.resolve();
  const listeners = new Set<Listener>();

  function getStorageRef() {
    if (!storageRef) {
      storageRef = getStorage();
    }
    return storageRef;
  }

  async function load() {
    const raw = await getStorageRef().getItem(PLAYLIST_COLLECTION_KEY);
    const reading = readStoredPlaylists(raw, now());
    collection = reading.collection;
    rawToBackUp = reading.lossy ? raw : null;
  }

  function ensureLoaded(): Promise<void> {
    if (loaded) {
      return Promise.resolve();
    }
    if (!loadPromise) {
      loadPromise = load().then(
        () => {
          loaded = true;
        },
        () => {
          // let a later call try again; until a read succeeds nothing is written
          loadPromise = null;
          throw new Error(PLAYLIST_LOAD_ERROR);
        }
      );
    }
    return loadPromise;
  }

  function persist(): Promise<void> {
    const write = writeChain.then(async () => {
      const storage = getStorageRef();
      if (rawToBackUp !== null) {
        await storage.setItem(`${PLAYLIST_BACKUP_KEY_PREFIX}${now()}`, rawToBackUp);
        rawToBackUp = null;
      }
      await storage.setItem(PLAYLIST_COLLECTION_KEY, JSON.stringify(collection));
    });
    // a failed save must not block the ones after it
    writeChain = write.catch(() => undefined);
    return write;
  }

  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // one screen failing to refresh must not stop the others
      }
    }
  }

  /**
   * Applies one change and saves it. When the save fails the change is taken back (unless
   * another change came after it), so the screen never shows something that is not stored.
   */
  async function mutate<T>(change: (current: PlaylistCollection) => { next: PlaylistCollection; result: T }): Promise<T> {
    await ensureLoaded();
    const before = collection;
    const { next, result } = change(collection);
    collection = next;
    try {
      await persist();
    } catch {
      if (collection === next) {
        collection = before;
      }
      throw new Error(PLAYLIST_SAVE_ERROR);
    }
    notify();
    return result;
  }

  function findPlaylistIndex(current: PlaylistCollection, id: string) {
    const index = current.playlists.findIndex((playlist) => playlist.id === id);
    if (index < 0) {
      throw new Error(PLAYLIST_NOT_FOUND_ERROR);
    }
    return index;
  }

  function replacePlaylistAt(current: PlaylistCollection, index: number, playlist: Playlist): PlaylistCollection {
    const playlists = [...current.playlists];
    playlists[index] = playlist;
    return { ...current, playlists };
  }

  return {
    listPlaylists: async (): Promise<Playlist[]> => {
      await ensureLoaded();
      return sortByUpdatedAtDesc(collection.playlists).map((playlist) => clonePlaylist(playlist));
    },
    getPlaylist: async (id: string): Promise<Playlist | null> => {
      await ensureLoaded();
      const found = collection.playlists.find((playlist) => playlist.id === id);
      return found ? clonePlaylist(found) : null;
    },
    createPlaylist: async (name: string): Promise<Playlist> => {
      const normalizedName = normalizePlaylistName(name);
      return mutate((current) => {
        const timestamp = now();
        const playlist: Playlist = {
          id: idFactory(),
          name: normalizedName,
          items: [],
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        return {
          next: { ...current, playlists: [...current.playlists, playlist] },
          result: clonePlaylist(playlist),
        };
      });
    },
    /**
     * Makes a playlist from a shared list in one save: the name gets a number when it is
     * already used, and either the whole playlist is stored or nothing is.
     */
    importPlaylist: async (name: string, songIds: string[]): Promise<Playlist> => {
      const normalizedSongIds = songIds.map((songId) => normalizeSongId(songId));
      if (normalizedSongIds.length > PLAYLIST_MAX_SONGS) {
        throw new Error(PLAYLIST_FULL_ERROR);
      }
      return mutate((current) => {
        const uniqueName = resolveImportedPlaylistName(
          name,
          current.playlists.map((playlist) => playlist.name)
        );
        const timestamp = now();
        const playlist: Playlist = {
          id: idFactory(),
          name: uniqueName,
          items: normalizedSongIds.map((songId, index) => ({ songId, addedAt: addedAtForImport(timestamp, index) })),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        return {
          next: { ...current, playlists: [...current.playlists, playlist] },
          result: clonePlaylist(playlist),
        };
      });
    },
    renamePlaylist: async (id: string, name: string): Promise<Playlist> => {
      const normalizedName = normalizePlaylistName(name);
      return mutate((current) => {
        const index = findPlaylistIndex(current, id);
        const nextPlaylist: Playlist = { ...current.playlists[index], name: normalizedName, updatedAt: now() };
        return { next: replacePlaylistAt(current, index, nextPlaylist), result: clonePlaylist(nextPlaylist) };
      });
    },
    deletePlaylist: async (id: string): Promise<void> => {
      await mutate((current) => ({
        next: { ...current, playlists: current.playlists.filter((playlist) => playlist.id !== id) },
        result: undefined,
      }));
    },
    addSongToPlaylist: async (id: string, songId: string): Promise<Playlist> => {
      const normalizedSongId = normalizeSongId(songId);
      return mutate((current) => {
        const index = findPlaylistIndex(current, id);
        const target = current.playlists[index];
        if (target.items.length >= PLAYLIST_MAX_SONGS) {
          throw new Error(PLAYLIST_FULL_ERROR);
        }
        const timestamp = now();
        const nextPlaylist: Playlist = {
          ...target,
          items: [...target.items, { songId: normalizedSongId, addedAt: timestamp }],
          updatedAt: timestamp,
        };
        return { next: replacePlaylistAt(current, index, nextPlaylist), result: clonePlaylist(nextPlaylist) };
      });
    },
    /**
     * Takes one entry out. The entry is named by its song and the time it was added, so a
     * second tap (or a list that changed meanwhile) can never take out a different song.
     */
    removeSong: async (id: string, item: PlaylistItemRef): Promise<Playlist> =>
      mutate((current) => {
        const index = findPlaylistIndex(current, id);
        const target = current.playlists[index];
        const itemIndex = target.items.findIndex((entry) => isSamePlaylistItem(entry, item));
        if (itemIndex < 0) {
          throw new Error(PLAYLIST_ITEM_NOT_FOUND_ERROR);
        }
        const nextPlaylist: Playlist = {
          ...target,
          items: target.items.filter((_, position) => position !== itemIndex),
          updatedAt: now(),
        };
        return { next: replacePlaylistAt(current, index, nextPlaylist), result: clonePlaylist(nextPlaylist) };
      }),
    /** Moves one entry up (offset -1) or down (+1); at either end it stays where it is. */
    moveSong: async (id: string, item: PlaylistItemRef, offset: number): Promise<Playlist> =>
      mutate((current) => {
        const index = findPlaylistIndex(current, id);
        const target = current.playlists[index];
        const fromIndex = target.items.findIndex((entry) => isSamePlaylistItem(entry, item));
        if (fromIndex < 0) {
          throw new Error(PLAYLIST_ITEM_NOT_FOUND_ERROR);
        }
        const toIndex = Math.min(target.items.length - 1, Math.max(0, fromIndex + Math.trunc(offset)));
        const nextItems = [...target.items];
        const [moved] = nextItems.splice(fromIndex, 1);
        nextItems.splice(toIndex, 0, moved);
        const nextPlaylist: Playlist = { ...target, items: nextItems, updatedAt: now() };
        return { next: replacePlaylistAt(current, index, nextPlaylist), result: clonePlaylist(nextPlaylist) };
      }),
    upsertPlaylist: async (playlist: Playlist): Promise<void> => {
      const normalized = parsePlaylist(playlist);
      await mutate((current) => {
        const index = current.playlists.findIndex((entry) => entry.id === normalized.id);
        const next =
          index >= 0
            ? replacePlaylistAt(current, index, clonePlaylist(normalized))
            : { ...current, playlists: [...current.playlists, clonePlaylist(normalized)] };
        return { next, result: undefined };
      });
    },
    /** Calls the listener after every saved change (from any screen). Returns the unsubscribe. */
    subscribe: (listener: Listener): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getCollectionForTest: async (): Promise<PlaylistCollection> => {
      await ensureLoaded();
      return cloneCollection(collection);
    },
  };
}

export type PlaylistRepository = ReturnType<typeof createPlaylistRepository>;

export const playlistRepository = createPlaylistRepository({});

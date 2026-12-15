const STORAGE_KEY = "recently_played_v1";
const DEFAULT_LIMIT = 30;

type StorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

/** Newest first, no duplicates, at most `limit` ids. */
export function pushRecent(ids: string[], songId: string, limit: number) {
  return [songId, ...ids.filter((id) => id !== songId)].slice(0, limit);
}

export function createRecentlyPlayedRepository(options: { storage?: StorageLike; limit?: number } = {}) {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const getStorage = () =>
    options.storage ?? (require("@react-native-async-storage/async-storage").default as StorageLike);
  const listeners = new Set<(ids: string[]) => void>();
  let cache: string[] | null = null;

  async function load() {
    if (cache) {
      return cache;
    }
    try {
      const raw = await getStorage().getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      cache = Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, limit) : [];
    } catch {
      cache = [];
    }
    return cache;
  }

  return {
    list: async () => [...(await load())],
    record: async (songId: string) => {
      const next = pushRecent(await load(), songId, limit);
      cache = next;
      for (const listener of listeners) {
        listener([...next]);
      }
      try {
        await getStorage().setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // history is a convenience; never break playback over it
      }
    },
    subscribe: (listener: (ids: string[]) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const recentlyPlayedRepository = createRecentlyPlayedRepository();

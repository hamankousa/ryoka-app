import { createRecentlyPlayedRepository, pushRecent } from "../../src/features/history/recentlyPlayed";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("recently played", () => {
  it("puts the newest first, removes duplicates and caps the length", () => {
    expect(pushRecent(["a", "b", "c"], "b", 5)).toEqual(["b", "a", "c"]);
    expect(pushRecent(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
    expect(pushRecent([], "a", 3)).toEqual(["a"]);
  });

  it("persists and notifies listeners", async () => {
    const storage = memoryStorage();
    const repo = createRecentlyPlayedRepository({ storage, limit: 3 });
    const seen: string[][] = [];
    const unsubscribe = repo.subscribe((ids) => seen.push(ids));

    await repo.record("m45");
    await repo.record("t2");
    await repo.record("m45");
    expect(await repo.list()).toEqual(["m45", "t2"]);
    expect(seen[seen.length - 1]).toEqual(["m45", "t2"]);
    unsubscribe();

    const reopened = createRecentlyPlayedRepository({ storage, limit: 3 });
    expect(await reopened.list()).toEqual(["m45", "t2"]);
  });

  it("survives broken stored data", async () => {
    const storage = memoryStorage();
    await storage.setItem("recently_played_v1", "{not json");
    const repo = createRecentlyPlayedRepository({ storage });
    expect(await repo.list()).toEqual([]);
  });
});

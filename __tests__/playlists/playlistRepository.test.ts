import {
  createPlaylistRepository,
  InMemoryPlaylistStorage,
  PLAYLIST_BACKUP_KEY_PREFIX,
  PLAYLIST_ITEM_NOT_FOUND_ERROR,
  PLAYLIST_LOAD_ERROR,
  PLAYLIST_SAVE_ERROR,
} from "../../src/features/playlists/playlistRepository";
import { PLAYLIST_FULL_ERROR, PLAYLIST_MAX_SONGS, PLAYLIST_NAME_ERROR } from "../../src/domain/playlist";

const KEY = "playlist_collection_v1";

function storedPlaylist(id: string, name: string, songIds: string[] = []) {
  return {
    id,
    name,
    items: songIds.map((songId, index) => ({ songId, addedAt: `2026-02-20T00:00:0${index}Z` })),
    createdAt: "2026-02-20T00:00:00Z",
    updatedAt: "2026-02-20T00:00:00Z",
  };
}

async function storageWith(value: unknown) {
  const storage = new InMemoryPlaylistStorage();
  await storage.setItem(KEY, typeof value === "string" ? value : JSON.stringify(value));
  return storage;
}

function makeRepo(storage: NonNullable<Parameters<typeof createPlaylistRepository>[0]>["storage"] = new InMemoryPlaylistStorage()) {
  let tick = 0;
  let seq = 0;
  return createPlaylistRepository({
    storage,
    now: () => `2026-02-21T00:00:${String(tick++).padStart(2, "0")}Z`,
    idFactory: () => `new-${++seq}`,
  });
}

describe("playlistRepository", () => {
  it("creates, renames, and deletes playlists", async () => {
    const storage = new InMemoryPlaylistStorage();
    let tick = 0;
    const repo = createPlaylistRepository({
      storage,
      now: () => `2026-02-20T00:00:0${tick++}Z`,
      idFactory: (() => {
        let seq = 0;
        return () => `pl-${++seq}`;
      })(),
    });

    const created = await repo.createPlaylist(" 通学 ");
    expect(created.id).toBe("pl-1");
    expect(created.name).toBe("通学");
    expect(created.items).toEqual([]);

    const renamed = await repo.renamePlaylist(created.id, " 練習 ");
    expect(renamed.name).toBe("練習");
    expect((await repo.getPlaylist(created.id))?.name).toBe("練習");

    await repo.deletePlaylist(created.id);
    expect(await repo.getPlaylist(created.id)).toBeNull();
    expect(await repo.listPlaylists()).toEqual([]);
  });

  it("adds songs, removes an entry, and moves an entry (named by song and time added)", async () => {
    const repo = makeRepo();

    await repo.createPlaylist("A");
    await repo.addSongToPlaylist("new-1", "m45");
    await repo.addSongToPlaylist("new-1", "m46");
    const added = await repo.addSongToPlaylist("new-1", "m47");
    const [m45, m46, m47] = added.items;

    await repo.moveSong("new-1", m47, -1);
    await repo.moveSong("new-1", m47, -1);
    await repo.moveSong("new-1", m47, -1); // already first: stays
    expect((await repo.getPlaylist("new-1"))?.items.map((item) => item.songId)).toEqual(["m47", "m45", "m46"]);

    await repo.removeSong("new-1", m45);
    const playlist = await repo.getPlaylist("new-1");
    expect(playlist?.items.map((item) => item.songId)).toEqual(["m47", "m46"]);
    expect(playlist?.items).toContainEqual(m46);
  });

  it("does not take out the next song when 外す is pressed twice", async () => {
    const repo = makeRepo(await storageWith({ version: 1, playlists: [storedPlaylist("pl-1", "A", ["m45", "m46", "m47"])] }));
    const playlist = await repo.getPlaylist("pl-1");
    const second = playlist!.items[1];

    await repo.removeSong("pl-1", second);
    await expect(repo.removeSong("pl-1", second)).rejects.toThrow(PLAYLIST_ITEM_NOT_FOUND_ERROR);

    expect((await repo.getPlaylist("pl-1"))?.items.map((item) => item.songId)).toEqual(["m45", "m47"]);
  });

  it("takes out only one copy of a song that is in the playlist twice", async () => {
    const repo = makeRepo();
    await repo.createPlaylist("A");
    await repo.addSongToPlaylist("new-1", "m45");
    const both = await repo.addSongToPlaylist("new-1", "m45");

    await repo.removeSong("new-1", both.items[1]);

    expect((await repo.getPlaylist("new-1"))?.items).toEqual([both.items[0]]);
  });

  it("restores from storage", async () => {
    const storage = await storageWith({ version: 1, playlists: [storedPlaylist("pl-1", "A", ["m45"])] });
    const repo = makeRepo(storage);

    const list = await repo.listPlaylists();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe("pl-1");
    expect(list[0].items[0].songId).toBe("m45");
  });

  it("rejects invalid input with messages for the person", async () => {
    const repo = makeRepo();

    await expect(repo.createPlaylist("")).rejects.toThrow(PLAYLIST_NAME_ERROR);
    await expect(repo.createPlaylist("あ".repeat(81))).rejects.toThrow(PLAYLIST_NAME_ERROR);
    await repo.createPlaylist("A");
    await expect(repo.renamePlaylist("new-1", " ")).rejects.toThrow(PLAYLIST_NAME_ERROR);
    await expect(repo.addSongToPlaylist("new-1", "")).rejects.toThrow("曲が指定されていません。");
    await expect(repo.addSongToPlaylist("missing", "m45")).rejects.toThrow("プレイリストが見つかりません。");
    await expect(repo.removeSong("new-1", { songId: "m45", addedAt: "x" })).rejects.toThrow(PLAYLIST_ITEM_NOT_FOUND_ERROR);
  });

  it("does not wipe stored playlists when writes start before the first read has finished", async () => {
    const storage = await storageWith({ version: 1, playlists: [storedPlaylist("pl-1", "ずっとある", ["m45"])] });
    const slowStorage = {
      getItem: async (key: string) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return storage.getItem(key);
      },
      setItem: (key: string, value: string) => storage.setItem(key, value),
    };
    const repo = makeRepo(slowStorage);

    // two screens write at the same time, right after start
    await Promise.all([repo.createPlaylist("一つ目"), repo.createPlaylist("二つ目")]);

    const fresh = makeRepo(storage);
    const names = (await fresh.listPlaylists()).map((playlist) => playlist.name).sort();
    expect(names).toEqual(["ずっとある", "一つ目", "二つ目"].sort());
  });

  it("refuses to write when the stored playlists cannot be read, and tries the read again later", async () => {
    const storage = await storageWith({ version: 1, playlists: [storedPlaylist("pl-1", "A")] });
    let failRead = true;
    const setItem = jest.fn((key: string, value: string) => storage.setItem(key, value));
    const repo = makeRepo({
      getItem: async (key: string) => {
        if (failRead) {
          throw new Error("storage denied");
        }
        return storage.getItem(key);
      },
      setItem,
    });

    await expect(repo.listPlaylists()).rejects.toThrow(PLAYLIST_LOAD_ERROR);
    await expect(repo.createPlaylist("B")).rejects.toThrow(PLAYLIST_LOAD_ERROR);
    expect(setItem).not.toHaveBeenCalled();

    failRead = false;
    await repo.createPlaylist("B");
    expect((await repo.listPlaylists()).map((playlist) => playlist.name).sort()).toEqual(["A", "B"]);
  });

  it("drops only the stored playlists that fail the check, and keeps the original text aside before saving", async () => {
    const original = {
      version: 1,
      playlists: [
        storedPlaylist("pl-1", "ふつう", ["m45"]),
        storedPlaylist("pl-2", "長".repeat(81), ["m46"]),
        { name: "id がない" },
        { ...storedPlaylist("pl-3", "一部だけ壊れた"), items: [{ songId: "m47", addedAt: "t" }, { songId: 5 }] },
      ],
    };
    const storage = await storageWith(original);
    const repo = makeRepo(storage);

    const list = await repo.listPlaylists();
    expect(list.map((playlist) => playlist.id).sort()).toEqual(["pl-1", "pl-2", "pl-3"]);
    expect(list.find((playlist) => playlist.id === "pl-2")?.name).toBe("長".repeat(80));
    expect(list.find((playlist) => playlist.id === "pl-3")?.items).toEqual([{ songId: "m47", addedAt: "t" }]);
    // reading alone writes nothing
    expect(storage.keys().filter((key) => key.startsWith(PLAYLIST_BACKUP_KEY_PREFIX))).toEqual([]);

    await repo.createPlaylist("新しい");

    const backupKeys = storage.keys().filter((key) => key.startsWith(PLAYLIST_BACKUP_KEY_PREFIX));
    expect(backupKeys).toHaveLength(1);
    expect(JSON.parse((await storage.getItem(backupKeys[0]))!)).toEqual(original);
  });

  it("keeps unreadable stored text aside instead of losing it", async () => {
    const storage = await storageWith("{not json");
    const repo = makeRepo(storage);

    expect(await repo.listPlaylists()).toEqual([]);
    await repo.createPlaylist("A");

    const backupKey = storage.keys().find((key) => key.startsWith(PLAYLIST_BACKUP_KEY_PREFIX));
    expect(await storage.getItem(backupKey!)).toBe("{not json");
  });

  it("does not make a backup when the stored playlists were fine", async () => {
    const storage = await storageWith({ version: 1, playlists: [storedPlaylist("pl-1", "A")] });
    const repo = makeRepo(storage);

    await repo.createPlaylist("B");

    expect(storage.keys()).toEqual([KEY]);
  });

  it("takes a change back when it could not be saved", async () => {
    const storage = new InMemoryPlaylistStorage();
    let failWrite = false;
    const repo = makeRepo({
      getItem: (key: string) => storage.getItem(key),
      setItem: async (key: string, value: string) => {
        if (failWrite) {
          throw new Error("disk full");
        }
        await storage.setItem(key, value);
      },
    });
    await repo.createPlaylist("A");

    failWrite = true;
    await expect(repo.createPlaylist("B")).rejects.toThrow(PLAYLIST_SAVE_ERROR);

    expect((await repo.listPlaylists()).map((playlist) => playlist.name)).toEqual(["A"]);
  });

  it("imports a shared playlist in one save, numbering the name within the length limit", async () => {
    const storage = await storageWith({ version: 1, playlists: [storedPlaylist("pl-1", "あ".repeat(80))] });
    const setItem = jest.fn((key: string, value: string) => storage.setItem(key, value));
    const repo = makeRepo({ getItem: (key: string) => storage.getItem(key), setItem });

    const imported = await repo.importPlaylist("あ".repeat(80), ["m45", "m46", "m45"]);

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(imported.name).toBe(`${"あ".repeat(76)} (2)`);
    expect(imported.name.length).toBeLessThanOrEqual(80);
    expect(imported.items.map((item) => item.songId)).toEqual(["m45", "m46", "m45"]);
  });

  it("tells the copies of a song in an import apart, so 外す takes out the row that was chosen", async () => {
    const repo = makeRepo();
    const imported = await repo.importPlaylist("通学", ["m45", "m46", "m45"]);

    const addedTimes = imported.items.map((item) => item.addedAt);
    expect(new Set(addedTimes).size).toBe(3);
    // still in the order they were added
    expect([...addedTimes].sort()).toEqual(addedTimes);

    const afterRemove = await repo.removeSong(imported.id, imported.items[2]);
    expect(afterRemove.items).toEqual(imported.items.slice(0, 2));

    const afterMove = await repo.moveSong(imported.id, imported.items[1], 1);
    expect(afterMove.items.map((item) => item.songId)).toEqual(["m45", "m46"]);
  });

  it("leaves no half-made playlist when an import cannot be saved", async () => {
    const storage = new InMemoryPlaylistStorage();
    const repo = makeRepo({
      getItem: (key: string) => storage.getItem(key),
      setItem: async () => {
        throw new Error("disk full");
      },
    });

    await expect(repo.importPlaylist("通学", ["m45", "m46"])).rejects.toThrow(PLAYLIST_SAVE_ERROR);
    expect(await repo.listPlaylists()).toEqual([]);
  });

  it("refuses more songs than one playlist may hold", async () => {
    const repo = makeRepo();
    const tooMany = Array.from({ length: PLAYLIST_MAX_SONGS + 1 }, () => "m45");

    await expect(repo.importPlaylist("多すぎ", tooMany)).rejects.toThrow(PLAYLIST_FULL_ERROR);
    expect(await repo.listPlaylists()).toEqual([]);
  });

  it("tells subscribers after each saved change", async () => {
    const repo = makeRepo();
    const listener = jest.fn();
    const unsubscribe = repo.subscribe(listener);

    await repo.createPlaylist("A");
    await repo.addSongToPlaylist("new-1", "m45");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    await repo.deletePlaylist("new-1");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

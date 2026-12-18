import {
  createOfflineRepo,
  InMemoryOfflineStorage,
  OfflineEntry,
  type OfflineFileSystem,
} from "../../src/features/offline/offlineRepo";

class FakeOfflineFileSystem implements OfflineFileSystem {
  private existing = new Set<string>();
  public createdDirs: string[] = [];
  public deletedFiles: string[] = [];

  constructor(paths: string[] = []) {
    paths.forEach((path) => this.existing.add(path));
  }

  async ensureDir(path: string): Promise<void> {
    this.createdDirs.push(path);
  }

  async exists(path: string): Promise<boolean> {
    return this.existing.has(path);
  }

  async delete(path: string): Promise<void> {
    this.existing.delete(path);
    this.deletedFiles.push(path);
  }

  seed(path: string) {
    this.existing.add(path);
  }

  listing: Record<string, string[]> = {};

  async list(dir: string): Promise<string[]> {
    return this.listing[dir] ?? [];
  }
}

/** Storage that takes a moment for each read and write, as AsyncStorage does. */
class SlowStorage extends InMemoryOfflineStorage {
  async read() {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return super.read();
  }

  async write(text: string) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return super.write(text);
  }
}

/** Lets repairs started by a read finish. */
function waitForWrites() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

function relativeFiles(songId: string) {
  return {
    vocalAudioPath: `audio/vocal/${songId}.mp3`,
    pianoAudioPath: `audio/piano/${songId}.midi`,
    lyricsPath: `lyrics/${songId}.html`,
    scorePath: `score/${songId}.pdf`,
  };
}

function buildEntry(songId: string, root: string): OfflineEntry {
  return {
    songId,
    updatedAt: "2026-02-06T00:00:00Z",
    downloadedAt: "2026-02-06T01:00:00Z",
    files: {
      vocalAudioPath: `${root}/audio/vocal/${songId}.mp3`,
      pianoAudioPath: `${root}/audio/piano/${songId}.midi`,
      lyricsPath: `${root}/lyrics/${songId}.html`,
      scorePath: `${root}/score/${songId}.pdf`,
    },
  };
}

describe("offlineRepo", () => {
  it("builds song paths and ensures directories", async () => {
    const storage = new InMemoryOfflineStorage();
    const fileSystem = new FakeOfflineFileSystem();
    const repo = createOfflineRepo({
      rootDir: "file:///doc/offline",
      storage,
      fileSystem,
    });

    const paths = await repo.prepareSongPaths("m45", { pianoExt: ".midi" });

    expect(paths.vocalAudioPath).toBe("file:///doc/offline/audio/vocal/m45.mp3");
    expect(paths.pianoAudioPath).toBe("file:///doc/offline/audio/piano/m45.midi");
    expect(paths.lyricsPath).toBe("file:///doc/offline/lyrics/m45.html");
    expect(paths.scorePath).toBe("file:///doc/offline/score/m45.pdf");
    expect(paths.vocalAlternatePaths).toBeUndefined();
    expect(fileSystem.createdDirs).toEqual([
      "file:///doc/offline",
      "file:///doc/offline/audio",
      "file:///doc/offline/audio/vocal",
      "file:///doc/offline/audio/piano",
      "file:///doc/offline/lyrics",
      "file:///doc/offline/score",
    ]);
  });

  it("stores and retrieves entries", async () => {
    const root = "file:///doc/offline";
    const storage = new InMemoryOfflineStorage();
    const repo = createOfflineRepo({
      rootDir: root,
      storage,
      fileSystem: new FakeOfflineFileSystem(),
    });

    await repo.upsertEntry(buildEntry("m45", root));
    await repo.upsertEntry(buildEntry("m46", root));

    const m45 = await repo.getEntry("m45");
    const list = await repo.listEntries();

    expect(m45?.songId).toBe("m45");
    expect(list.map((entry) => entry.songId)).toEqual(["m45", "m46"]);
  });

  it("deletes files and metadata", async () => {
    const root = "file:///doc/offline";
    const storage = new InMemoryOfflineStorage();
    const fileSystem = new FakeOfflineFileSystem();
    const repo = createOfflineRepo({ rootDir: root, storage, fileSystem });

    const entry = buildEntry("m45", root);
    fileSystem.seed(entry.files.vocalAudioPath);
    fileSystem.seed(entry.files.pianoAudioPath);
    fileSystem.seed(entry.files.lyricsPath);
    fileSystem.seed(entry.files.scorePath);
    await repo.upsertEntry(entry);

    await repo.deleteEntry("m45", { deleteFiles: true });

    expect(await repo.getEntry("m45")).toBeNull();
    expect(fileSystem.deletedFiles.sort()).toEqual([
      entry.files.lyricsPath,
      entry.files.pianoAudioPath,
      entry.files.scorePath,
      entry.files.vocalAudioPath,
    ].sort());
  });

  it("gives each score page image its own file and deletes them with the song", async () => {
    const root = "file:///doc/offline";
    const fileSystem = new FakeOfflineFileSystem();
    const repo = createOfflineRepo({ rootDir: root, storage: new InMemoryOfflineStorage(), fileSystem });

    const paths = await repo.prepareSongPaths("m45", { scoreImageExts: [".png", "jpg"] });
    expect(paths.scoreImagePaths).toEqual([`${root}/score/m45-p1.png`, `${root}/score/m45-p2.jpg`]);

    const entry = { ...buildEntry("m45", root), files: paths };
    [paths.vocalAudioPath, paths.pianoAudioPath, paths.lyricsPath, paths.scorePath, ...paths.scoreImagePaths!].forEach(
      (path) => fileSystem.seed(path)
    );
    await repo.upsertEntry(entry);
    await repo.deleteEntry("m45", { deleteFiles: true });

    expect(fileSystem.deletedFiles).toEqual(expect.arrayContaining(paths.scoreImagePaths!));
  });

  it("has no score image paths for a song without page images", async () => {
    const repo = createOfflineRepo({
      rootDir: "file:///doc/offline",
      storage: new InMemoryOfflineStorage(),
      fileSystem: new FakeOfflineFileSystem(),
    });
    expect((await repo.prepareSongPaths("m45")).scoreImagePaths).toBeUndefined();
  });

  describe("broken saved data", () => {
    it("reads nothing, keeps the broken text aside and starts afresh when the saved text is not JSON", async () => {
      const storage = new InMemoryOfflineStorage();
      storage.text = "{not json";
      const repo = createOfflineRepo({ rootDir: "file:///doc/offline", storage, fileSystem: new FakeOfflineFileSystem() });

      await expect(repo.getEntry("m45")).resolves.toBeNull();
      await expect(repo.listEntries()).resolves.toEqual([]);
      await waitForWrites();

      expect(storage.broken).toBe("{not json");
      expect(JSON.parse(storage.text!)).toEqual({ entries: {} });
    });

    it("leaves out entries without files or with paths outside the saved songs, and keeps the rest", async () => {
      const root = "file:///doc/offline";
      const storage = new InMemoryOfflineStorage();
      const good = { ...buildEntry("m45", root), files: relativeFiles("m45") };
      const raw = JSON.stringify({
        entries: {
          m45: good,
          m46: { songId: "m46", updatedAt: "x", downloadedAt: "x" },
          m47: { ...buildEntry("m47", root), files: { ...relativeFiles("m47"), lyricsPath: "../../Library/x.html" } },
          m48: { ...buildEntry("other", root), files: relativeFiles("m48") },
        },
      });
      storage.text = raw;
      const repo = createOfflineRepo({ rootDir: root, storage, fileSystem: new FakeOfflineFileSystem() });

      const list = await repo.listEntries();
      expect(list.map((entry) => entry.songId)).toEqual(["m45"]);
      expect(list[0].files.vocalAudioPath).toBe(`${root}/audio/vocal/m45.mp3`);
      await waitForWrites();
      expect(storage.broken).toBe(raw);
      expect(Object.keys(JSON.parse(storage.text!).entries)).toEqual(["m45"]);
    });

    it("does not overwrite the saved songs when the broken text cannot be kept aside", async () => {
      const storage = new InMemoryOfflineStorage();
      storage.text = "{not json";
      storage.keepBroken = async () => {
        throw new Error("disk full");
      };
      const repo = createOfflineRepo({ rootDir: "file:///doc/offline", storage, fileSystem: new FakeOfflineFileSystem() });

      await expect(repo.upsertEntry(buildEntry("m45", "file:///doc/offline"))).rejects.toThrow("disk full");
      expect(storage.text).toBe("{not json");
    });
  });

  describe("changes made together", () => {
    it("keeps both songs when two downloads are recorded at the same time", async () => {
      const root = "file:///doc/offline";
      const storage = new SlowStorage();
      const repo = createOfflineRepo({ rootDir: root, storage, fileSystem: new FakeOfflineFileSystem() });

      await Promise.all([repo.upsertEntry(buildEntry("m45", root)), repo.upsertEntry(buildEntry("m46", root))]);

      expect((await repo.listEntries()).map((entry) => entry.songId)).toEqual(["m45", "m46"]);
    });

    it("does not bring a deleted song back, nor lose another, when a delete and a save meet", async () => {
      const root = "file:///doc/offline";
      const storage = new SlowStorage();
      const repo = createOfflineRepo({ rootDir: root, storage, fileSystem: new FakeOfflineFileSystem() });
      await repo.upsertEntry(buildEntry("m45", root));

      await Promise.all([repo.deleteEntry("m45"), repo.upsertEntry(buildEntry("m46", root))]);

      expect((await repo.listEntries()).map((entry) => entry.songId)).toEqual(["m46"]);
    });

    it("goes on with later changes after one of them failed", async () => {
      const root = "file:///doc/offline";
      const storage = new InMemoryOfflineStorage();
      const repo = createOfflineRepo({ rootDir: root, storage, fileSystem: new FakeOfflineFileSystem() });

      await expect(
        repo.upsertEntry({ ...buildEntry("m45", root), files: { ...buildEntry("m45", root).files, scorePath: "/etc/passwd" } })
      ).rejects.toThrow();
      await repo.upsertEntry(buildEntry("m46", root));

      expect((await repo.listEntries()).map((entry) => entry.songId)).toEqual(["m46"]);
    });
  });

  describe("where the files are", () => {
    it("saves paths below the saved songs' folder and builds them from today's folder when read", async () => {
      const storage = new InMemoryOfflineStorage();
      const before = createOfflineRepo({
        rootDir: "file:///var/Containers/OLD-UUID/Documents/offline",
        storage,
        fileSystem: new FakeOfflineFileSystem(),
      });
      await before.upsertEntry({
        ...buildEntry("m45", "file:///var/Containers/OLD-UUID/Documents/offline"),
        files: {
          ...buildEntry("m45", "file:///var/Containers/OLD-UUID/Documents/offline").files,
          scoreImagePaths: ["file:///var/Containers/OLD-UUID/Documents/offline/score/m45-p1.png"],
        },
      });
      expect(JSON.parse(storage.text!).entries.m45.files.vocalAudioPath).toBe("audio/vocal/m45.mp3");

      // iOS moved the app's folder (an app update)
      const after = createOfflineRepo({
        rootDir: "file:///var/Containers/NEW-UUID/Documents/offline",
        storage,
        fileSystem: new FakeOfflineFileSystem(),
      });
      const entry = await after.getEntry("m45");
      expect(entry?.files.vocalAudioPath).toBe("file:///var/Containers/NEW-UUID/Documents/offline/audio/vocal/m45.mp3");
      expect(entry?.files.scoreImagePaths).toEqual(["file:///var/Containers/NEW-UUID/Documents/offline/score/m45-p1.png"]);
    });

    it("reads full paths saved by earlier versions from today's folder too", async () => {
      const storage = new InMemoryOfflineStorage();
      storage.text = JSON.stringify({ entries: { m45: buildEntry("m45", "file:///var/Containers/OLD-UUID/Documents/offline") } });
      const repo = createOfflineRepo({
        rootDir: "file:///var/Containers/NEW-UUID/Documents/offline",
        storage,
        fileSystem: new FakeOfflineFileSystem(),
      });

      const entry = await repo.getEntry("m45");
      expect(entry?.files.lyricsPath).toBe("file:///var/Containers/NEW-UUID/Documents/offline/lyrics/m45.html");
      expect(storage.broken).toBeNull();
    });

    it("gives only the saved files that are really on the phone", async () => {
      const root = "file:///doc/offline";
      const fileSystem = new FakeOfflineFileSystem();
      const repo = createOfflineRepo({ rootDir: root, storage: new InMemoryOfflineStorage(), fileSystem });
      const entry = {
        ...buildEntry("m45", root),
        files: {
          ...buildEntry("m45", root).files,
          scoreImagePaths: [`${root}/score/m45-p1.png`, `${root}/score/m45-p2.png`],
        },
      };
      await repo.upsertEntry(entry);
      fileSystem.seed(entry.files.pianoAudioPath);
      fileSystem.seed(entry.files.lyricsPath);
      fileSystem.seed(`${root}/score/m45-p1.png`);

      const usable = await repo.getUsableFiles("m45");
      expect(usable).toEqual({
        songId: "m45",
        vocalAudioPath: undefined,
        pianoAudioPath: entry.files.pianoAudioPath,
        lyricsPath: entry.files.lyricsPath,
        scorePath: undefined,
        // one page is missing: the pages are taken online
        scoreImagePaths: undefined,
        vocalAlternatePaths: undefined,
      });
      expect(await repo.getUsableFiles("m99")).toBeNull();
    });
  });

  describe("ids and file names", () => {
    it("refuses a song id that could leave the saved songs' folder", async () => {
      const repo = createOfflineRepo({
        rootDir: "file:///doc/offline",
        storage: new InMemoryOfflineStorage(),
        fileSystem: new FakeOfflineFileSystem(),
      });
      await expect(repo.prepareSongPaths("../../Library/x")).rejects.toThrow("曲の ID");
      await expect(repo.prepareSongPaths("m45/../x")).rejects.toThrow();
    });

    it("leaves out unsafe alternate ids and replaces unknown extensions", async () => {
      const repo = createOfflineRepo({
        rootDir: "file:///doc/offline",
        storage: new InMemoryOfflineStorage(),
        fileSystem: new FakeOfflineFileSystem(),
      });
      const paths = await repo.prepareSongPaths("m45", {
        vocalExt: ".mp3/../../x",
        pianoExt: "MIDI",
        vocalAlternateExtById: { guitar: ".mp3", "../evil": ".mp3" },
      });
      expect(paths.vocalAudioPath).toBe("file:///doc/offline/audio/vocal/m45.mp3");
      expect(paths.pianoAudioPath).toBe("file:///doc/offline/audio/piano/m45.midi");
      expect(paths.vocalAlternatePaths).toEqual({ guitar: "file:///doc/offline/audio/vocal/m45__alt-guitar.mp3" });
    });

    it("finds nothing for ids such as constructor or __proto__", async () => {
      const root = "file:///doc/offline";
      const repo = createOfflineRepo({ rootDir: root, storage: new InMemoryOfflineStorage(), fileSystem: new FakeOfflineFileSystem() });
      await repo.upsertEntry(buildEntry("m45", root));

      await expect(repo.getEntry("constructor")).resolves.toBeNull();
      await expect(repo.getEntry("__proto__")).resolves.toBeNull();
      await expect(repo.getEntry("toString")).resolves.toBeNull();
      await expect(repo.deleteEntry("constructor")).resolves.toBeUndefined();
    });
  });

  it("removes half-written downloads left by an app closed while downloading", async () => {
    const root = "file:///doc/offline";
    const fileSystem = new FakeOfflineFileSystem();
    fileSystem.listing = {
      [`${root}/audio/vocal`]: ["m45.mp3", "m45.mp3.m45-3.part"],
      [`${root}/score`]: ["m46.pdf.m46-1.part", "m46.pdf"],
    };
    const repo = createOfflineRepo({ rootDir: root, storage: new InMemoryOfflineStorage(), fileSystem });

    await expect(repo.removeLeftoverPartialFiles()).resolves.toBe(2);
    expect(fileSystem.deletedFiles.sort()).toEqual([
      `${root}/audio/vocal/m45.mp3.m45-3.part`,
      `${root}/score/m46.pdf.m46-1.part`,
    ]);
  });
});

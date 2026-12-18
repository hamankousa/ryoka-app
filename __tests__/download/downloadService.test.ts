import { SongManifestItem } from "../../src/domain/manifest";
import { createDownloadManager, DownloadAdapter } from "../../src/features/download/DownloadManager";
import {
  createDownloadService,
  FREE_SPACE_RESERVE_BYTES,
  InsufficientStorageError,
} from "../../src/features/download/downloadService";
import { OfflineEntry, OfflineSongPaths } from "../../src/features/offline/offlineRepo";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function songFixture(): SongManifestItem {
  return {
    id: "m45",
    title: "都ぞ弥生",
    updatedAt: "2026-02-17T00:00:00Z",
    audio: {
      vocalMp3Url: "https://example.com/audio/m45-vocal.mp3",
      pianoMp3Url: "https://example.com/audio/m45-piano.midi",
      vocalAlternates: [
        {
          id: "ch1",
          label: "合唱",
          mp3Url: "https://example.com/audio/m45-vocal-ch1.mp3",
        },
      ],
      defaultSource: "vocal",
      vocalSizeBytes: 120,
      vocalSha256: "audio-sha",
    },
    lyrics: {
      htmlUrl: "https://example.com/lyrics/m45.html",
      sizeBytes: 12,
      sha256: "lyrics-sha",
    },
    score: {
      pdfUrl: "https://example.com/score/m45.pdf",
      sizeBytes: 44,
      sha256: "score-sha",
    },
  };
}

function pathsFixture(songId: string): OfflineSongPaths {
  return {
    vocalAudioPath: `file:///offline/audio/vocal/${songId}.mp3`,
    pianoAudioPath: `file:///offline/audio/piano/${songId}.midi`,
    lyricsPath: `file:///offline/lyrics/${songId}.html`,
    scorePath: `file:///offline/score/${songId}.pdf`,
    vocalAlternatePaths: {
      ch1: `file:///offline/audio/vocal/${songId}__alt-ch1.mp3`,
    },
  };
}

function createOfflineRepoStub() {
  const entries = new Map<string, OfflineEntry>();
  return {
    prepareSongPaths: jest.fn(async (songId: string) => pathsFixture(songId)),
    upsertEntry: jest.fn(async (entry: OfflineEntry) => {
      entries.set(entry.songId, entry);
    }),
    listEntries: jest.fn(async () => [...entries.values()]),
    getEntry: jest.fn(async (songId: string) => entries.get(songId) ?? null),
    deleteEntry: jest.fn(async (songId: string) => {
      entries.delete(songId);
    }),
  };
}

function createHistoryStorageStub(initial: unknown = null) {
  let value = initial;
  return {
    get: jest.fn(async () => value),
    set: jest.fn(async (next: unknown) => {
      value = next;
    }),
  };
}

async function waitForSongStatus(
  service: ReturnType<typeof createDownloadService>,
  songId: string,
  statuses: string[]
) {
  const timeoutAt = Date.now() + 3000;
  while (Date.now() < timeoutAt) {
    const target = service.getJobBySongId(service.getSnapshot(), songId);
    if (target && statuses.includes(target.status)) {
      return target.status;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`status timeout for ${songId}`);
}

describe("downloadService", () => {
  it("stores offline entry sizes/hashes on completion and includes alternate vocals", async () => {
    const downloadedUrls: string[] = [];
    const adapter: DownloadAdapter = {
      download: async (sourceUrl) => {
        downloadedUrls.push(sourceUrl);
        if (sourceUrl === "https://example.com/audio/m45-vocal.mp3") {
          return { sizeBytes: 120 };
        }
        if (sourceUrl === "https://example.com/lyrics/m45.html") {
          return { sizeBytes: 12 };
        }
        if (sourceUrl === "https://example.com/score/m45.pdf") {
          return { sizeBytes: 44 };
        }
        return { sizeBytes: 77 };
      },
      exists: async () => true,
    };
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter,
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const offlineRepo = createOfflineRepoStub();
    const historyStorage = createHistoryStorageStub();

    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage,
      now: () => "2026-02-17T01:00:00Z",
      measureFileSize: async () => 77,
    });

    const song = songFixture();
    await service.downloadSong(song);
    await waitForSongStatus(service, song.id, ["completed"]);

    const entry = await service.getOfflineEntry(song.id);
    expect(entry).toBeTruthy();
    expect(entry?.sizes).toEqual({
      vocal: 120,
      piano: 77,
      lyrics: 12,
      score: 44,
    });
    // the piano part has no hash in the list: the vocal's must not be recorded for it
    expect(entry?.hashes).toEqual({
      vocal: "audio-sha",
      lyrics: "lyrics-sha",
      score: "score-sha",
    });
    expect(downloadedUrls).toEqual([
      song.audio.vocalMp3Url,
      song.audio.pianoMp3Url,
      song.lyrics.htmlUrl,
      song.score.pdfUrl,
      song.audio.vocalAlternates?.[0].mp3Url,
    ]);
  });

  it("also saves the score page images, so the score shows offline on Android", async () => {
    const downloaded: Array<[string, string]> = [];
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async (sourceUrl, destinationPath) => {
          downloaded.push([sourceUrl, destinationPath]);
          return {};
        },
        exists: async () => true,
      },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const offlineRepo = createOfflineRepoStub();
    offlineRepo.prepareSongPaths.mockImplementation(async (songId: string) => ({
      ...pathsFixture(songId),
      scoreImagePaths: [`file:///offline/score/${songId}-p1.png`, `file:///offline/score/${songId}-p2.png`],
    }));
    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage: createHistoryStorageStub(),
      measureFileSize: async () => 1,
    });
    const song = songFixture();
    song.score.imageUrls = ["https://example.com/score/img/m45-1.png", "https://example.com/score/img/m45-2.png"];

    await service.downloadSong(song);
    await waitForSongStatus(service, song.id, ["completed"]);

    expect(offlineRepo.prepareSongPaths).toHaveBeenCalledWith(
      "m45",
      expect.objectContaining({ scoreImageExts: [".png", ".png"] })
    );
    expect(downloaded).toEqual(
      expect.arrayContaining([
        ["https://example.com/score/img/m45-1.png", "file:///offline/score/m45-p1.png"],
        ["https://example.com/score/img/m45-2.png", "file:///offline/score/m45-p2.png"],
      ])
    );
  });

  it("tells screens again once the finished song is saved, so 未 turns into 済 at once", async () => {
    const events: string[] = [];
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: { download: async () => ({}), exists: async () => true },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const offlineRepo = createOfflineRepoStub();
    const upsert = offlineRepo.upsertEntry.getMockImplementation()!;
    offlineRepo.upsertEntry.mockImplementation(async (entry: OfflineEntry) => {
      // saving takes a moment, as AsyncStorage does
      await new Promise((resolve) => setTimeout(resolve, 10));
      await upsert(entry);
      events.push("saved");
    });
    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage: createHistoryStorageStub(),
      measureFileSize: async () => 1,
    });
    const unsubscribe = service.subscribe((snapshot) => {
      const job = snapshot.jobs.find((item) => item.songId === "m45");
      if (job?.status === "completed") {
        events.push("notice");
      }
    });

    await service.downloadSong(songFixture());
    await waitForSongStatus(service, "m45", ["completed"]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    unsubscribe();

    // the first notice comes before the save; the one that matters comes after it
    expect(events.lastIndexOf("notice")).toBeGreaterThan(events.indexOf("saved"));
  });

  it("writes the download history when a status changes, not on every progress step", async () => {
    const gate = deferred<void>();
    let report!: (value: number) => void;
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async (_url, _dest, onProgress) => {
          report = onProgress;
          await gate.promise;
          return {};
        },
        exists: async () => true,
      },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
      progressEmitMs: 1,
    });
    const historyStorage = createHistoryStorageStub();
    const service = createDownloadService({
      manager,
      offlineRepo: createOfflineRepoStub(),
      historyStorage,
      measureFileSize: async () => 1,
    });
    await service.downloadSong(songFixture());
    await waitForSongStatus(service, "m45", ["downloading"]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const writesBefore = historyStorage.set.mock.calls.length;

    for (let step = 1; step <= 20; step += 1) {
      report(step / 40);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(historyStorage.set.mock.calls.length).toBe(writesBefore);
    expect((await service.getSongDownloadMeta("m45"))?.progress).toBeGreaterThan(0);

    gate.resolve();
    await waitForSongStatus(service, "m45", ["completed"]);
  });

  it("normalizes unfinished history into interrupted failed status", async () => {
    const offlineRepo = createOfflineRepoStub();
    const historyStorage = createHistoryStorageStub({
      songs: {
        m50: {
          songId: "m50",
          status: "downloading",
          progress: 30,
          updatedAt: "2026-02-17T01:00:00Z",
          attempts: 1,
        },
      },
    });
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async () => ({}),
        exists: async () => true,
      },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });

    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage,
      now: () => "2026-02-17T02:00:00Z",
    });

    const meta = await service.getSongDownloadMeta("m50");
    expect(meta?.status).toBe("failed");
    expect(meta?.interrupted).toBe(true);
    expect(meta?.error).toContain("中断");
  });

  it("records a new job after a restart, although the last run's job had a bigger number", async () => {
    // job numbers start again from 1 with each start of the app
    const offlineRepo = createOfflineRepoStub();
    const historyStorage = createHistoryStorageStub({
      songs: {
        m45: {
          songId: "m45",
          jobId: "m45-37",
          status: "failed",
          progress: 30,
          updatedAt: "2026-02-17T01:00:00Z",
          attempts: 1,
          error: "ファイルを取得できませんでした（HTTP 503）。",
        },
      },
    });
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async () => ({}),
        exists: async () => true,
      },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage,
      now: () => "2026-02-17T02:00:00Z",
      measureFileSize: async () => 10,
    });

    const jobId = await service.downloadSong(songFixture());
    expect(jobId).toBe("m45-1");
    await waitForSongStatus(service, "m45", ["completed"]);
    await new Promise((resolve) => setTimeout(resolve, 30));

    const meta = await service.getSongDownloadMeta("m45");
    expect(meta).toMatchObject({ jobId: "m45-1", status: "completed", error: undefined });
    expect(historyStorage.set).toHaveBeenLastCalledWith(
      expect.objectContaining({ songs: expect.objectContaining({ m45: expect.objectContaining({ status: "completed" }) }) })
    );
  });

  it("retries failed songs as a new job", async () => {
    let calls = 0;
    const adapter: DownloadAdapter = {
      download: async (sourceUrl) => {
        calls += 1;
        if (calls === 1) {
          throw new Error("network");
        }
        if (sourceUrl === "https://example.com/audio/m45-vocal.mp3") {
          return { sizeBytes: 120 };
        }
        if (sourceUrl === "https://example.com/lyrics/m45.html") {
          return { sizeBytes: 12 };
        }
        if (sourceUrl === "https://example.com/score/m45.pdf") {
          return { sizeBytes: 44 };
        }
        return { sizeBytes: 20 };
      },
      exists: async () => true,
    };
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter,
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const offlineRepo = createOfflineRepoStub();
    const historyStorage = createHistoryStorageStub();

    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage,
      measureFileSize: async () => 20,
    });
    const song = songFixture();

    const firstJobId = await service.downloadSong(song);
    await waitForSongStatus(service, song.id, ["failed"]);
    const secondJobId = await service.retrySongDownload(song);
    await waitForSongStatus(service, song.id, ["completed"]);

    expect(secondJobId).not.toBe(firstJobId);
  });

  it("cancels active song download by songId", async () => {
    const slot = deferred<void>();
    const adapter: DownloadAdapter = {
      download: async () => {
        await slot.promise;
        return {};
      },
      exists: async () => true,
    };
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter,
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const offlineRepo = createOfflineRepoStub();
    const historyStorage = createHistoryStorageStub();

    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage,
    });

    const song = songFixture();
    await service.downloadSong(song);
    await Promise.resolve();
    service.cancelSongDownload(song.id);
    slot.resolve();
    // notices are gathered for a moment before they are passed on
    await new Promise((resolve) => setTimeout(resolve, 10));

    const meta = await service.getSongDownloadMeta(song.id);
    expect(meta?.status).toBe("cancelled");
  });

  it("downloads only the parts the song has, checking each against its listed size", async () => {
    const downloaded: Array<{ url: string; sizeBytes?: number; sha256?: string }> = [];
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async (sourceUrl) => {
          downloaded.push({ url: sourceUrl });
          return {};
        },
        exists: async () => true,
      },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const enqueue = jest.spyOn(manager, "enqueue");
    const offlineRepo = createOfflineRepoStub();
    offlineRepo.prepareSongPaths.mockImplementation(async (songId: string) => ({
      ...pathsFixture(songId),
      scoreImagePaths: [`file:///offline/score/${songId}-p1.png`],
    }));
    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage: createHistoryStorageStub(),
      now: () => "2026-02-17T01:00:00Z",
      // a file left over from an older, broken download of the missing vocal
      measureFileSize: async () => 9,
    });

    const pianoOnly: SongManifestItem = {
      id: "h26",
      title: "h26",
      updatedAt: "2026-02-17T00:00:00Z",
      audio: { pianoMp3Url: "https://example.com/p.midi", pianoSizeBytes: 9, pianoSha256: "p-sha", defaultSource: "piano" },
      lyrics: { htmlUrl: "https://example.com/l.html", sizeBytes: 9 },
      score: { imageUrls: ["https://example.com/1.png"], imageSizeBytes: [9], imageSha256: ["i-sha"] },
    };
    await service.downloadSong(pianoOnly);
    await waitForSongStatus(service, "h26", ["completed"]);

    expect(downloaded.map((item) => item.url)).toEqual([
      "https://example.com/p.midi",
      "https://example.com/l.html",
      "https://example.com/1.png",
    ]);
    const files = enqueue.mock.calls[0][0].files;
    expect(files.map(({ kind, sizeBytes, sha256 }) => ({ kind, sizeBytes, sha256 }))).toEqual([
      { kind: "piano", sizeBytes: 9, sha256: "p-sha" },
      { kind: "lyrics", sizeBytes: 9, sha256: undefined },
      { kind: "score", sizeBytes: 9, sha256: "i-sha" },
    ]);

    const entry = await service.getOfflineEntry("h26");
    expect(entry?.sizes).toEqual({ piano: 9, lyrics: 9 });
    expect(entry?.hashes).toEqual({ piano: "p-sha" });
  });

  it("with the older song list (no sizes), saves a song whose vocal, piano part or score is not on the host", async () => {
    // manifest.json names every file, also of songs that have none; the host answers 404 for those
    const missing = new Set(["https://example.com/audio/vocal/h26.mp3", "https://example.com/score/img/h26-1.png"]);
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async (sourceUrl, destinationPath) => ({
          httpStatus: missing.has(sourceUrl) ? 404 : 200,
          sizeBytes: 5,
          tempPath: `${destinationPath}.part`,
        }),
        exists: async () => true,
        commit: async () => {},
        discard: async () => {},
      },
      concurrency: 1,
      retryLimit: 3,
      sleep: async () => {},
    });
    const enqueue = jest.spyOn(manager, "enqueue");
    const offlineRepo = createOfflineRepoStub();
    offlineRepo.prepareSongPaths.mockImplementation(async (songId: string) => ({
      ...pathsFixture(songId),
      scoreImagePaths: [`file:///offline/score/${songId}-p1.png`],
    }));
    const service = createDownloadService({
      manager,
      offlineRepo,
      historyStorage: createHistoryStorageStub(),
      now: () => "2026-02-17T01:00:00Z",
      measureFileSize: async () => undefined,
    });

    const olderListSong: SongManifestItem = {
      id: "h26",
      title: "姫月に重ねて",
      updatedAt: "2026-02-16T14:33:00.027Z",
      audio: {
        vocalMp3Url: "https://example.com/audio/vocal/h26.mp3",
        pianoMp3Url: "https://example.com/audio/piano/h26.midi",
        defaultSource: "vocal",
      },
      lyrics: { htmlUrl: "https://example.com/lyrics/h26.html" },
      score: { pdfUrl: "https://example.com/score/h26.pdf", imageUrls: ["https://example.com/score/img/h26-1.png"] },
    };
    await service.downloadSong(olderListSong);
    await expect(waitForSongStatus(service, "h26", ["completed", "failed"])).resolves.toBe("completed");

    // only the lyrics must be there; every other part may be missing from the older list
    expect(enqueue.mock.calls[0][0].files.map(({ kind, optional }) => ({ kind, optional }))).toEqual([
      { kind: "vocal", optional: true },
      { kind: "piano", optional: true },
      { kind: "lyrics", optional: undefined },
      { kind: "score", optional: true },
      { kind: "score", optional: true },
    ]);
    expect(await service.getOfflineEntry("h26")).not.toBeNull();

    // the new list gives a size and hash for every file: nothing of it may be missing
    enqueue.mockClear();
    await service.downloadSong(songFixture());
    await waitForSongStatus(service, "m45", ["completed", "failed"]);
    const newerFiles = enqueue.mock.calls[0][0].files;
    expect(newerFiles.filter((file) => file.sizeBytes !== undefined).every((file) => !file.optional)).toBe(true);
  });

  describe("the same song twice", () => {
    it("queues a song once when download is tapped twice quickly", async () => {
      const gate = deferred<void>();
      const enqueued: string[] = [];
      const manager = createDownloadManager({
        statusEmitMs: 0,
        adapter: {
          download: async () => {
            await gate.promise;
            return {};
          },
          exists: async () => true,
        },
        concurrency: 1,
        retryLimit: 0,
        sleep: async () => {},
      });
      const enqueue = manager.enqueue;
      manager.enqueue = (job) => {
        enqueued.push(job.songId);
        return enqueue(job);
      };
      const service = createDownloadService({
        manager,
        offlineRepo: createOfflineRepoStub(),
        historyStorage: createHistoryStorageStub(),
        measureFileSize: async () => 1,
      });
      const song = songFixture();

      const [first, second] = await Promise.all([service.downloadSong(song), service.downloadSong(song)]);
      // and once more while it is downloading, as the retry button would
      const third = await service.retrySongDownload(song);

      expect(enqueued).toEqual(["m45"]);
      expect(second).toBe(first);
      expect(third).toBe(first);
      gate.resolve();
      await waitForSongStatus(service, "m45", ["completed"]);
    });
  });

  it("takes the newest job by its number, also from the tenth job on", () => {
    const service = createDownloadService({
      manager: createDownloadManager({ adapter: { download: async () => ({}), exists: async () => true } }),
      offlineRepo: createOfflineRepoStub(),
      historyStorage: createHistoryStorageStub(),
    });
    const snapshot = {
      activeCount: 0,
      jobs: [
        { jobId: "m40-10", songId: "m40", status: "downloading" as const, progress: 0, attempts: 0 },
        { jobId: "m40-9", songId: "m40", status: "cancelled" as const, progress: 0, attempts: 0 },
      ],
    };
    expect(service.getJobBySongId(snapshot, "m40")?.jobId).toBe("m40-10");
  });

  describe("failures while recording", () => {
    it("marks the song failed when it cannot be recorded as saved", async () => {
      const manager = createDownloadManager({
        statusEmitMs: 0,
        adapter: { download: async () => ({}), exists: async () => true },
        concurrency: 1,
        retryLimit: 3,
        sleep: async () => {},
      });
      const offlineRepo = createOfflineRepoStub();
      offlineRepo.upsertEntry.mockRejectedValue(new Error("storage full"));
      const service = createDownloadService({
        manager,
        offlineRepo,
        historyStorage: createHistoryStorageStub(),
        measureFileSize: async () => 1,
      });

      await service.downloadSong(songFixture());
      await waitForSongStatus(service, "m45", ["failed", "completed"]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      const meta = await service.getSongDownloadMeta("m45");
      expect(meta?.status).toBe("failed");
      expect(meta?.error).toContain("記録できませんでした");
      expect(await service.getOfflineEntry("m45")).toBeNull();
    });

    it("keeps going when the history cannot be written, and writes it with the next change", async () => {
      const manager = createDownloadManager({
        statusEmitMs: 0,
        adapter: { download: async () => ({}), exists: async () => true },
        concurrency: 1,
        retryLimit: 0,
        sleep: async () => {},
      });
      const historyStorage = createHistoryStorageStub();
      historyStorage.set.mockRejectedValue(new Error("disk full"));
      const service = createDownloadService({
        manager,
        offlineRepo: createOfflineRepoStub(),
        historyStorage,
        measureFileSize: async () => 1,
      });

      await service.downloadSong(songFixture());
      await waitForSongStatus(service, "m45", ["completed"]);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect((await service.getSongDownloadMeta("m45"))?.status).toBe("completed");

      historyStorage.set.mockResolvedValue(undefined);
      await service.downloadSong({ ...songFixture(), id: "m46" });
      await waitForSongStatus(service, "m46", ["completed"]);
      await new Promise((resolve) => setTimeout(resolve, 10));
      const written = historyStorage.set.mock.calls.at(-1)?.[0] as { songs: Record<string, { status: string }> };
      expect(written.songs.m45.status).toBe("completed");
      expect(written.songs.m46.status).toBe("completed");
    });
  });

  describe("free space before a bulk download", () => {
    function bulkService(freeBytes: number | undefined) {
      const manager = createDownloadManager({
        statusEmitMs: 0,
        adapter: { download: async () => ({}), exists: async () => true },
        concurrency: 1,
        retryLimit: 0,
        sleep: async () => {},
      });
      const enqueue = jest.spyOn(manager, "enqueue");
      const service = createDownloadService({
        manager,
        offlineRepo: createOfflineRepoStub(),
        historyStorage: createHistoryStorageStub(),
        measureFileSize: async () => 1,
        getFreeDiskBytes: async () => freeBytes,
      });
      return { service, enqueue };
    }
    const songs = ["m40", "m41", "m42"].map((id) => ({ ...songFixture(), id, audio: { ...songFixture().audio, sizeBytes: undefined } }));

    it("refuses, in Japanese and before queuing anything, when the songs would not fit", async () => {
      const { service, enqueue } = bulkService(50 * 1024 * 1024);

      const attempt = service.downloadSongsBulk(songs);
      await expect(attempt).rejects.toBeInstanceOf(InsufficientStorageError);
      await expect(attempt).rejects.toThrow(/空き容量が足りません。3曲を保存するには、およそ\d+MBの空きが必要です（いまの空きは50MB）/);
      expect(enqueue).not.toHaveBeenCalled();
    });

    it("goes ahead when there is room, or when the free space cannot be told", async () => {
      const roomy = bulkService(FREE_SPACE_RESERVE_BYTES + 100 * 1024 * 1024);
      await expect(roomy.service.downloadSongsBulk(songs)).resolves.toHaveLength(3);

      const unknown = bulkService(undefined);
      await expect(unknown.service.downloadSongsBulk(songs)).resolves.toHaveLength(3);
    });
  });

  describe("ids and file names", () => {
    it("refuses a song whose id could leave the saved songs' folder", async () => {
      const offlineRepo = createOfflineRepoStub();
      const service = createDownloadService({
        manager: createDownloadManager({ adapter: { download: async () => ({}), exists: async () => true } }),
        offlineRepo,
        historyStorage: createHistoryStorageStub(),
      });

      await expect(service.downloadSong({ ...songFixture(), id: "../../Library" })).rejects.toThrow("曲の ID");
      expect(offlineRepo.prepareSongPaths).not.toHaveBeenCalled();
    });

    it("skips a song with a bad id in a bulk download, and still queues the songs after it", async () => {
      const offlineRepo = createOfflineRepoStub();
      const service = createDownloadService({
        manager: createDownloadManager({
          statusEmitMs: 0,
          adapter: { download: async () => ({}), exists: async () => true },
        }),
        offlineRepo,
        historyStorage: createHistoryStorageStub(),
        measureFileSize: async () => 1,
        getFreeDiskBytes: async () => undefined,
      });

      const jobIds = await service.downloadSongsBulk([
        { ...songFixture(), id: "m44" },
        { ...songFixture(), id: "../../Library" },
        songFixture(),
      ]);

      expect(jobIds).toHaveLength(2);
      expect(offlineRepo.prepareSongPaths.mock.calls.map((call) => call[0])).toEqual(["m44", "m45"]);
    });

    it("takes only known file extensions from the URLs", async () => {
      const offlineRepo = createOfflineRepoStub();
      const service = createDownloadService({
        manager: createDownloadManager({ statusEmitMs: 0, adapter: { download: async () => ({}), exists: async () => true } }),
        offlineRepo,
        historyStorage: createHistoryStorageStub(),
        measureFileSize: async () => 1,
      });
      const song = songFixture();
      song.audio.vocalMp3Url = "https://example.com/audio/m45.exe";
      song.audio.pianoMp3Url = "https://example.com/audio/m45.MIDI?v=2";
      song.score.imageUrls = ["https://example.com/img/m45-1.JPG", "https://example.com/img/m45-2.svg"];

      await service.downloadSong(song);

      expect(offlineRepo.prepareSongPaths).toHaveBeenCalledWith(
        "m45",
        expect.objectContaining({ vocalExt: ".mp3", pianoExt: ".midi", scoreImageExts: [".jpg", ".png"] })
      );
      await waitForSongStatus(service, "m45", ["completed"]);
    });

    it("finds no download history for ids such as constructor", async () => {
      const service = createDownloadService({
        manager: createDownloadManager({ adapter: { download: async () => ({}), exists: async () => true } }),
        offlineRepo: createOfflineRepoStub(),
        historyStorage: createHistoryStorageStub({ songs: { m45: { status: "failed" }, "../x": { status: "failed" } } }),
      });
      await expect(service.getSongDownloadMeta("constructor")).resolves.toBeNull();
      await expect(service.getSongDownloadMeta("../x")).resolves.toBeNull();
      expect((await service.listDownloadMetas()).map((meta) => meta.songId)).toEqual(["m45"]);
    });
  });

  it("removes half-written files left from the last run before the first download starts", async () => {
    const order: string[] = [];
    const offlineRepo = {
      ...createOfflineRepoStub(),
      removeLeftoverPartialFiles: jest.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push("cleaned");
        return 1;
      }),
    };
    const manager = createDownloadManager({
      statusEmitMs: 0,
      adapter: {
        download: async () => {
          order.push("download");
          return {};
        },
        exists: async () => true,
      },
      concurrency: 1,
      retryLimit: 0,
      sleep: async () => {},
    });
    const service = createDownloadService({ manager, offlineRepo, historyStorage: createHistoryStorageStub(), measureFileSize: async () => 1 });

    await service.downloadSong(songFixture());
    await waitForSongStatus(service, "m45", ["completed"]);
    expect(order[0]).toBe("cleaned");
  });
});


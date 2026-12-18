import { SongManifestItem } from "../../src/domain/manifest";
import { createDownloadManager, DownloadAdapter } from "../../src/features/download/DownloadManager";
import { createDownloadService } from "../../src/features/download/downloadService";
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
});


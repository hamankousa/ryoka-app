import {
  createDownloadManager,
  DownloadAdapter,
  DownloadJobStatus,
  jobSequence,
} from "../../src/features/download/DownloadManager";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function waitForFinal(
  manager: ReturnType<typeof createDownloadManager>,
  jobId: string
): Promise<DownloadJobStatus> {
  return new Promise((resolve) => {
    const stop = manager.subscribe((snapshot) => {
      const target = snapshot.jobs.find((job) => job.jobId === jobId);
      if (!target) return;
      if (target.status === "completed" || target.status === "failed") {
        stop();
        resolve(target.status);
      }
    });
  });
}

describe("DownloadManager", () => {
  it("limits concurrent jobs", async () => {
    const slots = [deferred<void>(), deferred<void>(), deferred<void>()];
    let index = 0;
    let active = 0;
    let maxActive = 0;

    const adapter: DownloadAdapter = {
      download: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        const local = slots[index++];
        await local.promise;
        active -= 1;
        return {};
      },
      exists: async () => true,
    };

    const manager = createDownloadManager({
      adapter,
      concurrency: 2,
      retryLimit: 3,
      sleep: async () => {},
    });

    const j1 = manager.enqueue({
      songId: "m45",
      files: [{ kind: "lyrics", sourceUrl: "a", destinationPath: "1" }],
    });
    const j2 = manager.enqueue({
      songId: "m46",
      files: [{ kind: "lyrics", sourceUrl: "b", destinationPath: "2" }],
    });
    const j3 = manager.enqueue({
      songId: "m47",
      files: [{ kind: "lyrics", sourceUrl: "c", destinationPath: "3" }],
    });

    await Promise.resolve();
    expect(maxActive).toBe(2);

    slots[0].resolve();
    slots[1].resolve();
    slots[2].resolve();

    await Promise.all([
      waitForFinal(manager, j1),
      waitForFinal(manager, j2),
      waitForFinal(manager, j3),
    ]);

    expect(maxActive).toBe(2);
  });

  it("retries failed downloads and eventually completes", async () => {
    let attempts = 0;

    const adapter: DownloadAdapter = {
      download: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("temporary");
        }
        return {};
      },
      exists: async () => true,
    };

    const manager = createDownloadManager({
      adapter,
      concurrency: 2,
      retryLimit: 3,
      sleep: async () => {},
    });

    const jobId = manager.enqueue({
      songId: "m45",
      files: [{ kind: "lyrics", sourceUrl: "a", destinationPath: "1" }],
    });

    const status = await waitForFinal(manager, jobId);
    expect(status).toBe("completed");
    expect(attempts).toBe(3);
  });

  it("tracks progress and validates metadata", async () => {
    const progresses: number[] = [];

    const adapter: DownloadAdapter = {
      download: async (_src, _dest, onProgress) => {
        onProgress(0.4);
        onProgress(1);
        return { sha256: "ok", sizeBytes: 10 };
      },
      exists: async () => true,
    };

    const manager = createDownloadManager({
      adapter,
      concurrency: 2,
      retryLimit: 3,
      sleep: async () => {},
    });

    const stop = manager.subscribe((snapshot) => {
      const item = snapshot.jobs[0];
      if (item) {
        progresses.push(item.progress);
      }
    });

    const jobId = manager.enqueue({
      songId: "m45",
      files: [
        {
          kind: "vocal",
          sourceUrl: "a",
          destinationPath: "1",
          sha256: "ok",
          sizeBytes: 10,
        },
        {
          kind: "lyrics",
          sourceUrl: "b",
          destinationPath: "2",
        },
      ],
    });

    const status = await waitForFinal(manager, jobId);
    stop();

    expect(status).toBe("completed");
    expect(progresses.some((value) => value > 0)).toBe(true);
    expect(progresses[progresses.length - 1]).toBe(100);
  });

  it("cancels queued jobs before start", async () => {
    const adapter: DownloadAdapter = {
      download: async () => {
        throw new Error("should not run");
      },
      exists: async () => true,
    };

    const manager = createDownloadManager({
      adapter,
      concurrency: 1,
      retryLimit: 1,
      sleep: async () => {},
    });

    const jobId = manager.enqueue({
      songId: "m90",
      files: [{ kind: "lyrics", sourceUrl: "a", destinationPath: "1" }],
    });
    manager.cancel(jobId);

    const snapshot = manager.getSnapshot();
    const job = snapshot.jobs.find((item) => item.jobId === jobId);
    expect(job?.status).toBe("cancelled");
  });

  it("keeps cancelled downloading jobs from becoming completed", async () => {
    const slot = deferred<void>();
    let cancelled = false;
    const adapter: DownloadAdapter = {
      download: async () => {
        await slot.promise;
        return {};
      },
      exists: async () => true,
      cancel: () => {
        cancelled = true;
      },
    };

    const manager = createDownloadManager({
      adapter,
      concurrency: 1,
      retryLimit: 1,
      sleep: async () => {},
    });

    const jobId = manager.enqueue({
      songId: "m91",
      files: [{ kind: "lyrics", sourceUrl: "a", destinationPath: "1" }],
    });

    await Promise.resolve();
    manager.cancel(jobId);
    slot.resolve();
    await Promise.resolve();

    const job = manager.getSnapshot().jobs.find((item) => item.jobId === jobId);
    expect(cancelled).toBe(true);
    expect(job?.status).toBe("cancelled");
  });

  it("passes progress on a few times a second, not on every chunk the file system reports", async () => {
    const gate = deferred<void>();
    const adapter: DownloadAdapter = {
      download: async (_url, _dest, onProgress) => {
        // the file system reports every few kilobytes: thousands of times for one song
        for (let i = 1; i <= 2000; i += 1) {
          onProgress(i / 2000);
        }
        await gate.promise;
        return {};
      },
      exists: async () => true,
    };
    const manager = createDownloadManager({ adapter, concurrency: 1, retryLimit: 0, progressEmitMs: 20 });
    let notices = 0;
    let lastProgress = 0;
    manager.subscribe((snapshot) => {
      notices += 1;
      lastProgress = snapshot.jobs[0]?.progress ?? 0;
    });
    const jobId = manager.enqueue({
      songId: "m45",
      files: [{ kind: "vocal", sourceUrl: "https://example.com/a.mp3", destinationPath: "file:///a.mp3" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 60));

    // subscribe + queued + downloading + one gathered progress notice
    expect(notices).toBeLessThanOrEqual(5);
    expect(lastProgress).toBe(100);

    gate.resolve();
    await expect(waitForFinal(manager, jobId)).resolves.toBe("completed");
  });

  describe("checking what was downloaded", () => {
    /** An adapter that writes to `<dest>.part` and records what happens to the files. */
    function partAdapter(results: Record<string, { httpStatus?: number; sizeBytes?: number; hash?: string }>) {
      const log: string[] = [];
      const adapter: DownloadAdapter = {
        download: async (sourceUrl, destinationPath) => {
          const result = results[sourceUrl] ?? { httpStatus: 200, sizeBytes: 10 };
          return { httpStatus: result.httpStatus, sizeBytes: result.sizeBytes, tempPath: `${destinationPath}.part` };
        },
        exists: async () => true,
        commit: async (tempPath, destinationPath) => {
          log.push(`commit ${tempPath} -> ${destinationPath}`);
        },
        discard: async (path) => {
          log.push(`discard ${path}`);
        },
        hashFile: async (path) => {
          const source = Object.keys(results).find((url) => path.startsWith(url.replace("https://x/", "")));
          return source ? results[source].hash : undefined;
        },
      };
      return { adapter, log };
    }

    function finalJob(manager: ReturnType<typeof createDownloadManager>, jobId: string) {
      return waitForFinal(manager, jobId).then(() => manager.getSnapshot().jobs.find((job) => job.jobId === jobId)!);
    }

    it("fails a file the server did not have (404), without trying again, and keeps nothing of it", async () => {
      let calls = 0;
      const { adapter, log } = partAdapter({ "https://x/a": { httpStatus: 404, sizeBytes: 1200 } });
      const download = adapter.download;
      adapter.download = async (...args) => {
        calls += 1;
        return download(...args);
      };
      const manager = createDownloadManager({ adapter, retryLimit: 3, sleep: async () => {}, statusEmitMs: 0 });

      const jobId = manager.enqueue({ songId: "h26", files: [{ kind: "vocal", sourceUrl: "https://x/a", destinationPath: "a" }] });
      const job = await finalJob(manager, jobId);

      expect(job.status).toBe("failed");
      expect(job.error).toBe("ファイルを取得できませんでした（HTTP 404）。");
      expect(calls).toBe(1);
      expect(log).toEqual(["discard a.part"]);
    });

    it("saves the song without a file the list does not vouch for, when the server has none (404 / 410)", async () => {
      const { adapter, log } = partAdapter({
        "https://x/vocal": { httpStatus: 404, sizeBytes: 1200 },
        "https://x/score": { httpStatus: 410, sizeBytes: 900 },
      });
      const manager = createDownloadManager({ adapter, retryLimit: 3, sleep: async () => {}, statusEmitMs: 0 });

      const jobId = manager.enqueue({
        songId: "h26",
        files: [
          { kind: "vocal", sourceUrl: "https://x/vocal", destinationPath: "vocal", optional: true },
          { kind: "piano", sourceUrl: "https://x/piano", destinationPath: "piano", optional: true },
          { kind: "lyrics", sourceUrl: "https://x/lyrics", destinationPath: "lyrics" },
          { kind: "score", sourceUrl: "https://x/score", destinationPath: "score", optional: true },
        ],
      });
      const job = await finalJob(manager, jobId);

      expect(job.status).toBe("completed");
      expect(job.attempts).toBe(0);
      // the error pages are thrown away; the parts the server has are saved
      expect(log).toEqual([
        "discard vocal.part",
        "discard score.part",
        "commit piano.part -> piano",
        "commit lyrics.part -> lyrics",
      ]);
    });

    it("still fails a missing optional file on other errors, and missing lyrics always", async () => {
      const serverError = partAdapter({ "https://x/vocal": { httpStatus: 503, sizeBytes: 10 } });
      const manager = createDownloadManager({
        adapter: serverError.adapter,
        retryLimit: 0,
        sleep: async () => {},
        statusEmitMs: 0,
      });
      const busy = manager.enqueue({
        songId: "h26",
        files: [
          { kind: "vocal", sourceUrl: "https://x/vocal", destinationPath: "vocal", optional: true },
          { kind: "lyrics", sourceUrl: "https://x/lyrics", destinationPath: "lyrics" },
        ],
      });
      expect((await finalJob(manager, busy)).error).toBe("ファイルを取得できませんでした（HTTP 503）。");

      const noLyrics = partAdapter({ "https://x/lyrics": { httpStatus: 404, sizeBytes: 10 } });
      const other = createDownloadManager({ adapter: noLyrics.adapter, retryLimit: 3, sleep: async () => {}, statusEmitMs: 0 });
      const lyricsJob = other.enqueue({
        songId: "h30",
        files: [
          { kind: "vocal", sourceUrl: "https://x/vocal", destinationPath: "vocal", optional: true },
          { kind: "lyrics", sourceUrl: "https://x/lyrics", destinationPath: "lyrics" },
        ],
      });
      const failed = await finalJob(other, lyricsJob);
      expect(failed.status).toBe("failed");
      expect(failed.error).toBe("ファイルを取得できませんでした（HTTP 404）。");
      expect(noLyrics.log).toEqual(["discard vocal.part", "discard lyrics.part"]);
    });

    it("tries a server error (503) again", async () => {
      let calls = 0;
      const adapter: DownloadAdapter = {
        download: async () => {
          calls += 1;
          return { httpStatus: calls < 2 ? 503 : 200, sizeBytes: 5 };
        },
        exists: async () => true,
      };
      const manager = createDownloadManager({ adapter, retryLimit: 3, sleep: async () => {}, statusEmitMs: 0 });
      const jobId = manager.enqueue({ songId: "m45", files: [{ kind: "vocal", sourceUrl: "a", destinationPath: "a" }] });

      await expect(waitForFinal(manager, jobId)).resolves.toBe("completed");
      expect(calls).toBe(2);
    });

    it("fails an empty file", async () => {
      const { adapter, log } = partAdapter({ "https://x/a": { httpStatus: 200, sizeBytes: 0 } });
      const manager = createDownloadManager({ adapter, retryLimit: 0, sleep: async () => {}, statusEmitMs: 0 });
      const jobId = manager.enqueue({ songId: "m45", files: [{ kind: "lyrics", sourceUrl: "https://x/a", destinationPath: "a" }] });

      const job = await finalJob(manager, jobId);
      expect(job.status).toBe("failed");
      expect(job.error).toContain("空");
      expect(log).toEqual(["discard a.part"]);
    });

    it("checks size and SHA-256 when the song list gives them (in any letter case)", async () => {
      const { adapter } = partAdapter({
        "https://x/a": { httpStatus: 200, sizeBytes: 10, hash: "ABCDEF" },
        "https://x/b": { httpStatus: 200, sizeBytes: 10, hash: "999999" },
      });
      const manager = createDownloadManager({ adapter, retryLimit: 3, sleep: async () => {}, statusEmitMs: 0 });

      const good = manager.enqueue({
        songId: "m45",
        files: [{ kind: "vocal", sourceUrl: "https://x/a", destinationPath: "a", sizeBytes: 10, sha256: "abcdef" }],
      });
      await expect(waitForFinal(manager, good)).resolves.toBe("completed");

      const badHash = manager.enqueue({
        songId: "m46",
        files: [{ kind: "vocal", sourceUrl: "https://x/b", destinationPath: "b", sha256: "abcdef" }],
      });
      const hashJob = await finalJob(manager, badHash);
      expect(hashJob.status).toBe("failed");
      expect(hashJob.error).toContain("中身");
      // a mismatch is not tried again
      expect(hashJob.attempts).toBe(1);

      const badSize = manager.enqueue({
        songId: "m47",
        files: [{ kind: "vocal", sourceUrl: "https://x/a", destinationPath: "c", sizeBytes: 11 }],
      });
      expect((await finalJob(manager, badSize)).error).toContain("大きさ");
    });
  });

  describe("temporary files", () => {
    it("moves the files into place only after every file of the song passed", async () => {
      const log: string[] = [];
      const adapter: DownloadAdapter = {
        download: async (sourceUrl, destinationPath) => {
          log.push(`download ${sourceUrl}`);
          return { httpStatus: sourceUrl === "b" ? 404 : 200, sizeBytes: 3, tempPath: `${destinationPath}.part` };
        },
        exists: async () => true,
        commit: async (tempPath) => {
          log.push(`commit ${tempPath}`);
        },
        discard: async (path) => {
          log.push(`discard ${path}`);
        },
      };
      const manager = createDownloadManager({ adapter, retryLimit: 0, sleep: async () => {}, statusEmitMs: 0 });
      const jobId = manager.enqueue({
        songId: "m45",
        files: [
          { kind: "vocal", sourceUrl: "a", destinationPath: "A" },
          { kind: "piano", sourceUrl: "b", destinationPath: "B" },
          { kind: "lyrics", sourceUrl: "c", destinationPath: "C" },
        ],
      });

      await expect(waitForFinal(manager, jobId)).resolves.toBe("failed");
      // the saved copies were never touched; both temporary files were removed
      expect(log).toEqual(["download a", "download b", "discard A.part", "discard B.part"]);
    });

    it("commits every file after the last one passed, then records the song, then says completed", async () => {
      const log: string[] = [];
      const adapter: DownloadAdapter = {
        download: async (_sourceUrl, destinationPath) => ({ httpStatus: 200, sizeBytes: 3, tempPath: `${destinationPath}.part` }),
        exists: async () => true,
        commit: async (tempPath) => {
          log.push(`commit ${tempPath}`);
        },
      };
      const manager = createDownloadManager({ adapter, retryLimit: 0, sleep: async () => {}, statusEmitMs: 0 });
      manager.subscribe((snapshot) => {
        if (snapshot.jobs[0]?.status === "completed" && !log.includes("completed")) {
          log.push("completed");
        }
      });
      const jobId = manager.enqueue({
        songId: "m45",
        files: [
          { kind: "vocal", sourceUrl: "a", destinationPath: "A" },
          { kind: "lyrics", sourceUrl: "c", destinationPath: "C" },
        ],
        finalize: async () => {
          log.push("recorded");
        },
      });

      await waitForFinal(manager, jobId);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(log).toEqual(["commit A.part", "commit C.part", "recorded", "completed"]);
    });

    it("throws away what was downloaded when the job is cancelled meanwhile", async () => {
      const gate = deferred<void>();
      const discarded: string[] = [];
      const committed: string[] = [];
      const adapter: DownloadAdapter = {
        download: async (_sourceUrl, destinationPath) => {
          await gate.promise;
          return { httpStatus: 200, sizeBytes: 3, tempPath: `${destinationPath}.part` };
        },
        exists: async () => true,
        commit: async (tempPath) => {
          committed.push(tempPath);
        },
        discard: async (path) => {
          discarded.push(path);
        },
      };
      const manager = createDownloadManager({ adapter, retryLimit: 0, sleep: async () => {}, statusEmitMs: 0 });
      const jobId = manager.enqueue({ songId: "m45", files: [{ kind: "vocal", sourceUrl: "a", destinationPath: "A" }] });
      await Promise.resolve();
      manager.cancel(jobId);
      gate.resolve();
      await new Promise((resolve) => setTimeout(resolve, 5));

      expect(discarded).toEqual(["A.part"]);
      expect(committed).toEqual([]);
    });
  });

  it("fails the job, in Japanese, when recording the saved song fails", async () => {
    const manager = createDownloadManager({
      adapter: { download: async () => ({}), exists: async () => true },
      retryLimit: 3,
      sleep: async () => {},
      statusEmitMs: 0,
    });
    const jobId = manager.enqueue({
      songId: "m45",
      files: [{ kind: "vocal", sourceUrl: "a", destinationPath: "A" }],
      finalize: async () => {
        throw new Error("QuotaExceededError");
      },
    });

    await expect(waitForFinal(manager, jobId)).resolves.toBe("failed");
    const job = manager.getSnapshot().jobs.find((item) => item.jobId === jobId);
    expect(job?.error).toBe("保存した曲を記録できませんでした。QuotaExceededError");
  });

  describe("finished jobs kept", () => {
    it("drops the oldest finished jobs beyond the limit", async () => {
      const manager = createDownloadManager({
        adapter: { download: async () => ({}), exists: async () => true },
        retryLimit: 0,
        sleep: async () => {},
        statusEmitMs: 0,
        maxFinishedJobs: 2,
      });
      for (const songId of ["m1", "m2", "m3", "m4"]) {
        const id = manager.enqueue({ songId, files: [{ kind: "vocal", sourceUrl: "a", destinationPath: songId }] });
        await waitForFinal(manager, id);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));

      expect(manager.getSnapshot().jobs.map((job) => job.songId)).toEqual(["m3", "m4"]);
    });

    it("keeps one finished job per song when the song is downloaded again", async () => {
      const manager = createDownloadManager({
        adapter: { download: async () => ({}), exists: async () => true },
        retryLimit: 0,
        sleep: async () => {},
        statusEmitMs: 0,
      });
      const first = manager.enqueue({ songId: "m45", files: [{ kind: "vocal", sourceUrl: "a", destinationPath: "A" }] });
      await waitForFinal(manager, first);
      const second = manager.enqueue({ songId: "m45", files: [{ kind: "vocal", sourceUrl: "a", destinationPath: "A" }] });
      await waitForFinal(manager, second);

      expect(manager.getSnapshot().jobs.map((job) => job.jobId)).toEqual([second]);
    });
  });

  it("orders job ids by their number, not as text", () => {
    expect(jobSequence("m40-10")).toBeGreaterThan(jobSequence("m40-9"));
    expect(jobSequence("a-b-c-12")).toBe(12);
    expect(jobSequence("m40-restored")).toBe(-1);
  });
});

export type DownloadFileKind = "vocal" | "piano" | "lyrics" | "score";

export type DownloadFile = {
  kind: DownloadFileKind;
  sourceUrl: string;
  destinationPath: string;
  sizeBytes?: number;
  sha256?: string;
  /**
   * The song list does not vouch that this file exists. The older manifest.json lists every
   * vocal / piano / score URL, also of files never made, with no size or hash; the app reads it
   * while the content host has no manifest.v2.json. When the server says it has no such file
   * (404 / 410), the song is saved without it instead of failing as a whole.
   */
  optional?: boolean;
};

export type DownloadJob = {
  songId: string;
  files: DownloadFile[];
  /**
   * Runs once every file is checked and in place, before the job counts as completed
   * (records the saved song). When it fails, the job fails: "completed" always means saved.
   */
  finalize?: () => Promise<void>;
};

export type DownloadJobStatus =
  | "queued"
  | "downloading"
  | "retrying"
  | "cancelled"
  | "completed"
  | "failed";

export type DownloadResult = {
  sizeBytes?: number;
  sha256?: string;
  /** The HTTP status of the response, when the adapter knows it. */
  httpStatus?: number;
  /**
   * Where the bytes were written, when not straight to the destination (`*.part`). They are
   * moved to the destination with `commit` only after every file of the song passed its checks,
   * so a stopped or failed download never breaks the copy saved before.
   */
  tempPath?: string;
};

export interface DownloadAdapter {
  download(
    sourceUrl: string,
    destinationPath: string,
    onProgress: (value0to1: number) => void,
    context?: { jobId: string; fileKind: DownloadFileKind }
  ): Promise<DownloadResult>;
  exists(path: string): Promise<boolean>;
  cancel?(jobId: string): void | Promise<void>;
  /** Moves a checked download from its temporary file to its destination (replacing it). */
  commit?(tempPath: string, destinationPath: string): Promise<void>;
  /** Removes a temporary file that will not be used. */
  discard?(path: string): Promise<void>;
  /** The SHA-256 of a file in hex, to compare with the one the song list gives. */
  hashFile?(path: string): Promise<string | undefined>;
}

/** A failure that trying again will not fix (the file is not on the server, or not the one listed). */
export class PermanentDownloadError extends Error {}

/**
 * The order number in a job id (`<songId>-<number>`). Ids must be compared by this number:
 * compared as text, "m40-10" comes before "m40-9".
 */
export function jobSequence(jobId: string): number {
  const value = Number(jobId.slice(jobId.lastIndexOf("-") + 1));
  return Number.isInteger(value) ? value : -1;
}

/** The server's answer that it has no such file (an optional file is then left out). */
function isNotOnServer(httpStatus: number | undefined) {
  return httpStatus === 404 || httpStatus === 410;
}

function describeError(error: unknown) {
  return error instanceof Error && error.message ? error.message : "ダウンロードに失敗しました。";
}

type InternalJob = {
  jobId: string;
  job: DownloadJob;
  status: DownloadJobStatus;
  progress: number;
  attempts: number;
  isActive: boolean;
  error?: string;
};

export type DownloadSnapshot = {
  activeCount: number;
  jobs: Array<{
    jobId: string;
    songId: string;
    status: DownloadJobStatus;
    progress: number;
    attempts: number;
    error?: string;
  }>;
};

function normalizeProgress(value: number) {
  const bounded = Math.max(0, Math.min(100, value));
  return Number.isFinite(bounded) ? bounded : 0;
}

export function createDownloadManager({
  adapter,
  concurrency = 2,
  retryLimit = 3,
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  retryBaseMs = 300,
  progressEmitMs = 300,
  statusEmitMs = 80,
  maxFinishedJobs = 300,
}: {
  adapter: DownloadAdapter;
  concurrency?: number;
  retryLimit?: number;
  sleep?: (ms: number) => Promise<void>;
  retryBaseMs?: number;
  /**
   * Progress notices are sent at most this often. The file system reports progress for every
   * few kilobytes; passing each one on made every song list in the app re-read the saved
   * entries and redraw, and the app used two CPU cores while downloading.
   */
  progressEmitMs?: number;
  /**
   * Status changes are gathered this long before they are told, so queuing all 152 songs
   * at once reaches the screens as one notice instead of 152.
   */
  statusEmitMs?: number;
  /**
   * Finished jobs kept for the screens (the newest per song is what they read). Older ones
   * are dropped, oldest first, so the list does not grow for as long as the app runs.
   */
  maxFinishedJobs?: number;
}) {
  let activeCount = 0;
  let sequence = 0;
  const jobs = new Map<string, InternalJob>();
  const queue: string[] = [];
  const listeners = new Set<(snapshot: DownloadSnapshot) => void>();
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  let emitDueAt = Infinity;

  /** Tell listeners within `delayMs`; one notice carries every change made meanwhile. */
  const scheduleEmit = (delayMs: number) => {
    const dueAt = Date.now() + delayMs;
    if (emitTimer && emitDueAt <= dueAt) {
      return;
    }
    if (emitTimer) {
      clearTimeout(emitTimer);
    }
    emitDueAt = dueAt;
    emitTimer = setTimeout(emitNow, delayMs);
  };

  const emit = () => scheduleEmit(statusEmitMs);

  const isStoppedStatus = (status: DownloadJobStatus) =>
    status === "completed" || status === "failed" || status === "cancelled";

  const isFinished = (item: InternalJob) => isStoppedStatus(item.status) && !item.isActive;

  /** Drops finished jobs beyond `maxFinishedJobs`, oldest first (Map order is queuing order). */
  const pruneFinishedJobs = () => {
    let finished = 0;
    for (const item of jobs.values()) {
      if (isFinished(item)) {
        finished += 1;
      }
    }
    for (const [jobId, item] of jobs) {
      if (finished <= maxFinishedJobs) {
        break;
      }
      if (isFinished(item)) {
        jobs.delete(jobId);
        finished -= 1;
      }
    }
  };

  const emitNow = () => {
    if (emitTimer) {
      clearTimeout(emitTimer);
      emitTimer = null;
    }
    emitDueAt = Infinity;
    pruneFinishedJobs();
    const snapshot: DownloadSnapshot = {
      activeCount,
      jobs: Array.from(jobs.values()).map((item) => ({
        jobId: item.jobId,
        songId: item.job.songId,
        status: item.status,
        progress: item.progress,
        attempts: item.attempts,
        error: item.error,
      })),
    };
    listeners.forEach((listener) => listener(snapshot));
  };

  const updateJob = (jobId: string, patch: Partial<InternalJob>) => {
    const current = jobs.get(jobId);
    if (!current) return;
    jobs.set(jobId, { ...current, ...patch });
    emit();
  };

  /** Progress only: kept at once, told to listeners a moment later, together with any other. */
  const updateProgress = (jobId: string, progress: number) => {
    const current = jobs.get(jobId);
    if (!current) return;
    const changed = Math.floor(current.progress) !== Math.floor(progress);
    jobs.set(jobId, { ...current, progress });
    if (changed) {
      scheduleEmit(progressEmitMs);
    }
  };

  const finishActiveJob = (jobId: string) => {
    const target = jobs.get(jobId);
    if (!target || !target.isActive) {
      return;
    }
    const nextActive = Math.max(0, activeCount - 1);
    activeCount = nextActive;
    jobs.set(jobId, {
      ...target,
      isActive: false,
    });
  };

  const isCancelled = (jobId: string) => {
    const current = jobs.get(jobId);
    return !current || current.status === "cancelled";
  };

  /**
   * Checks a downloaded file before it may replace anything: the server answered 2xx, the file
   * is there and not empty, and its size and SHA-256 match the song list when it gives them.
   * (The file system writes the body of an error page to the file too; that used to be saved
   * as the song.)
   */
  const validateDownload = async (file: DownloadFile, result: DownloadResult) => {
    const path = result.tempPath ?? file.destinationPath;
    const status = result.httpStatus;
    if (status !== undefined && (status < 200 || status > 299)) {
      const message = `ファイルを取得できませんでした（HTTP ${status}）。`;
      // a 4xx answer (other than "timeout" / "too many") will be the same next time
      throw status >= 400 && status < 500 && status !== 408 && status !== 429
        ? new PermanentDownloadError(message)
        : new Error(message);
    }
    if (!(await adapter.exists(path))) {
      throw new Error("ダウンロードしたファイルが見つかりません。");
    }
    if (result.sizeBytes === 0) {
      throw new Error("中身が空のファイルが届きました。");
    }
    if (file.sizeBytes !== undefined && result.sizeBytes !== undefined && file.sizeBytes !== result.sizeBytes) {
      throw new PermanentDownloadError("ファイルの大きさが曲データの記録と合いません。");
    }
    if (file.sha256) {
      const actual = result.sha256 ?? (adapter.hashFile ? await adapter.hashFile(path) : undefined);
      if (actual && actual.toLowerCase() !== file.sha256.toLowerCase()) {
        throw new PermanentDownloadError("ファイルの中身が曲データの記録と合いません。");
      }
    }
  };

  const discardAll = async (paths: string[]) => {
    for (const path of paths) {
      try {
        await adapter.discard?.(path);
      } catch {
        // a leftover temporary file is removed on the next start
      }
    }
  };

  /** Downloads and checks every file; false when the job was cancelled meanwhile. */
  const runJob = async (internal: InternalJob): Promise<boolean> => {
    const total = internal.job.files.length;
    const downloaded: Array<{ tempPath: string; destinationPath: string }> = [];
    const temporary = () => downloaded.map((item) => item.tempPath);
    try {
      for (let fileIndex = 0; fileIndex < total; fileIndex += 1) {
        if (isCancelled(internal.jobId)) {
          await discardAll(temporary());
          return false;
        }
        const file = internal.job.files[fileIndex];
        const result =
          (await adapter.download(
            file.sourceUrl,
            file.destinationPath,
            (value) => {
              if (isCancelled(internal.jobId)) {
                return;
              }
              const progress = ((fileIndex + Math.max(0, Math.min(value, 1))) / total) * 100;
              updateProgress(internal.jobId, normalizeProgress(progress));
            },
            { jobId: internal.jobId, fileKind: file.kind }
          )) ?? {};
        const leftOut = Boolean(file.optional) && isNotOnServer(result.httpStatus);
        if (result.tempPath) {
          if (leftOut) {
            // the body of the error page: never saved
            await discardAll([result.tempPath]);
          } else {
            downloaded.push({ tempPath: result.tempPath, destinationPath: file.destinationPath });
          }
        }
        if (isCancelled(internal.jobId)) {
          await discardAll(temporary());
          return false;
        }
        if (!leftOut) {
          await validateDownload(file, result);
        }
        const finishedProgress = ((fileIndex + 1) / total) * 100;
        updateProgress(internal.jobId, normalizeProgress(finishedProgress));
      }
      if (isCancelled(internal.jobId)) {
        await discardAll(temporary());
        return false;
      }
    } catch (error) {
      await discardAll(temporary());
      throw error;
    }
    // every file passed: only now replace the saved copies
    for (let index = 0; index < downloaded.length; index += 1) {
      const item = downloaded[index];
      try {
        await adapter.commit?.(item.tempPath, item.destinationPath);
      } catch (error) {
        await discardAll(downloaded.slice(index).map((rest) => rest.tempPath));
        throw new Error(`ファイルを保存できませんでした。${describeError(error)}`);
      }
    }
    return true;
  };

  const scheduleRetry = async (jobId: string, attempts: number) => {
    const waitMs = retryBaseMs * 2 ** Math.max(0, attempts - 1);
    updateJob(jobId, { status: "retrying", attempts });
    await sleep(waitMs);
    const current = jobs.get(jobId);
    if (!current || current.status === "cancelled") {
      return;
    }
    queue.push(jobId);
    pump();
  };

  const complete = (jobId: string) => {
    const target = jobs.get(jobId);
    if (!target || target.status === "cancelled") {
      finishActiveJob(jobId);
      emit();
      pump();
      return;
    }
    updateJob(jobId, { status: "completed", progress: 100 });
    finishActiveJob(jobId);
    emit();
    pump();
  };

  const fail = async (jobId: string, error: unknown) => {
    const target = jobs.get(jobId);
    if (!target) {
      // only finished (inactive) jobs are ever dropped: its slot was already given back
      emit();
      pump();
      return;
    }
    if (target.status === "cancelled") {
      finishActiveJob(jobId);
      emit();
      pump();
      return;
    }

    const nextAttempt = target.attempts + 1;
    if (nextAttempt <= retryLimit && !(error instanceof PermanentDownloadError)) {
      finishActiveJob(jobId);
      emit();
      await scheduleRetry(jobId, nextAttempt);
      return;
    }

    updateJob(jobId, {
      status: "failed",
      attempts: nextAttempt,
      error: describeError(error),
    });
    finishActiveJob(jobId);
    emit();
    pump();
  };

  const startJob = async (jobId: string) => {
    const target = jobs.get(jobId);
    if (!target) {
      return;
    }
    activeCount += 1;
    updateJob(jobId, {
      status: "downloading",
      isActive: true,
      error: undefined,
    });

    let finished: boolean;
    try {
      finished = await runJob(target);
    } catch (error) {
      await fail(jobId, error);
      return;
    }
    if (finished && target.job.finalize && !isCancelled(jobId)) {
      try {
        await target.job.finalize();
      } catch (error) {
        // the files are in place but not recorded: downloading again would not help
        await fail(jobId, new PermanentDownloadError(`保存した曲を記録できませんでした。${describeError(error)}`));
        return;
      }
    }
    complete(jobId);
  };

  const pump = () => {
    while (activeCount < concurrency && queue.length > 0) {
      const nextId = queue.shift();
      if (!nextId) {
        break;
      }
      const target = jobs.get(nextId);
      if (!target || isStoppedStatus(target.status)) {
        continue;
      }
      void startJob(nextId);
    }
  };

  return {
    enqueue: (job: DownloadJob) => {
      if (job.files.length === 0) {
        throw new Error("download job requires at least one file");
      }
      sequence += 1;
      const jobId = `${job.songId}-${sequence}`;
      // earlier finished jobs of the song are of no more use once it is queued again
      for (const [otherId, item] of jobs) {
        if (item.job.songId === job.songId && isFinished(item)) {
          jobs.delete(otherId);
        }
      }
      jobs.set(jobId, {
        jobId,
        job,
        status: "queued",
        progress: 0,
        attempts: 0,
        isActive: false,
      });
      queue.push(jobId);
      emit();
      pump();
      return jobId;
    },
    cancel: (jobId: string) => {
      const target = jobs.get(jobId);
      if (!target || isStoppedStatus(target.status)) {
        return;
      }

      const wasQueued = target.status === "queued" || target.status === "retrying";
      if (wasQueued) {
        const nextQueue = queue.filter((id) => id !== jobId);
        queue.splice(0, queue.length, ...nextQueue);
      }

      if (target.isActive) {
        finishActiveJob(jobId);
      }

      updateJob(jobId, {
        status: "cancelled",
        error: "cancelled",
      });

      if (target.isActive && adapter.cancel) {
        void adapter.cancel(jobId);
      }

      emit();
      pump();
    },
    subscribe: (listener: (snapshot: DownloadSnapshot) => void) => {
      listeners.add(listener);
      listener({
        activeCount,
        jobs: Array.from(jobs.values()).map((item) => ({
          jobId: item.jobId,
          songId: item.job.songId,
          status: item.status,
          progress: item.progress,
          attempts: item.attempts,
          error: item.error,
        })),
      });
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): DownloadSnapshot => ({
      activeCount,
      jobs: Array.from(jobs.values()).map((item) => ({
        jobId: item.jobId,
        songId: item.job.songId,
        status: item.status,
        progress: item.progress,
        attempts: item.attempts,
        error: item.error,
      })),
    }),
  };
}

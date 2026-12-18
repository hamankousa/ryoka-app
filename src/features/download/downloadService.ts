import { hasSongUpdate } from "./updateDetection";
import { SongManifestItem } from "../../domain/manifest";
import {
  createOfflineRepo,
  isSafeOfflineId,
  OfflineEntry,
  OfflineSongPaths,
  UsableOfflineFiles,
} from "../offline/offlineRepo";
import {
  createDownloadManager,
  DownloadAdapter,
  DownloadFile,
  DownloadFileKind,
  DownloadResult,
  DownloadSnapshot,
  DownloadJobStatus,
  jobSequence,
} from "./DownloadManager";

const DOWNLOAD_HISTORY_KEY = "download_job_history_v1";
const INTERRUPTED_ERROR_MESSAGE = "ダウンロードが中断されました。再試行してください。";

/** What one song takes on the phone when the song list does not say (today about 2.4 MB). */
export const ESTIMATED_SONG_BYTES = 3 * 1024 * 1024;
/** Left free after a bulk download, so the phone itself keeps working. */
export const FREE_SPACE_RESERVE_BYTES = 100 * 1024 * 1024;

const AUDIO_EXTENSIONS = new Set([".mp3", ".m4a", ".aac", ".wav", ".ogg", ".mid", ".midi"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export type SongDownloadMeta = {
  songId: string;
  jobId: string;
  status: DownloadJobStatus;
  progress: number;
  attempts: number;
  updatedAt: string;
  error?: string;
  interrupted?: boolean;
};

export type BulkDownloadProgress = {
  total: number;
  queued: number;
  downloading: number;
  completed: number;
  failed: number;
  cancelled: number;
  progress: number;
};

/**
 * What screens get: the manager's snapshot plus `savedRevision`, which goes up each time the
 * saved songs change (a download finished and was recorded, or a song was deleted). Screens
 * re-read the saved entries only when it or a job's status changes, not on every progress step.
 */
export type ServiceDownloadSnapshot = DownloadSnapshot & { savedRevision: number };

/** A bulk download that would not fit on the phone; the message is for the reader. */
export class InsufficientStorageError extends Error {
  constructor(
    readonly requiredBytes: number,
    readonly freeBytes: number,
    songCount: number
  ) {
    super(
      `空き容量が足りません。${songCount}曲を保存するには、およそ${formatMegabytes(requiredBytes)}の空きが必要です` +
        `（いまの空きは${formatMegabytes(freeBytes)}）。写真やアプリを整理して空きを増やすか、曲を減らしてからもう一度お試しください。`
    );
    this.name = "InsufficientStorageError";
  }
}

function formatMegabytes(bytes: number) {
  return `${Math.max(0, Math.ceil(bytes / (1024 * 1024)))}MB`;
}

type DownloadHistoryData = {
  songs: Record<string, SongDownloadMeta>;
};

interface DownloadHistoryStorage {
  get(): Promise<unknown | null>;
  set(data: DownloadHistoryData): Promise<void>;
}

interface OfflineRepoPort {
  prepareSongPaths(songId: string, extensions?: {
    vocalExt?: string;
    pianoExt?: string;
    vocalAlternateExtById?: Record<string, string | undefined>;
    scoreImageExts?: string[];
  }): Promise<OfflineSongPaths>;
  upsertEntry(entry: OfflineEntry): Promise<void>;
  listEntries(): Promise<OfflineEntry[]>;
  getEntry(songId: string): Promise<OfflineEntry | null>;
  deleteEntry(songId: string, options?: { deleteFiles?: boolean }): Promise<void>;
  getUsableFiles?(songId: string): Promise<UsableOfflineFiles | null>;
  removeLeftoverPartialFiles?(): Promise<number>;
}

/** A record without the usual inherited keys, so ids such as "constructor" find nothing. */
function createRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

class AsyncStorageDownloadHistoryStorage implements DownloadHistoryStorage {
  private fallbackStorage = new Map<string, string>();

  private getStorage() {
    try {
      return require("@react-native-async-storage/async-storage")
        .default as {
        getItem: (key: string) => Promise<string | null>;
        setItem: (key: string, value: string) => Promise<void>;
      };
    } catch {
      return {
        getItem: async (key: string) => this.fallbackStorage.get(key) ?? null,
        setItem: async (key: string, value: string) => {
          this.fallbackStorage.set(key, value);
        },
      };
    }
  }

  async get(): Promise<unknown | null> {
    const raw = await this.getStorage().getItem(DOWNLOAD_HISTORY_KEY);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async set(data: DownloadHistoryData): Promise<void> {
    await this.getStorage().setItem(DOWNLOAD_HISTORY_KEY, JSON.stringify(data));
  }
}

type LegacyFileSystem = {
  createDownloadResumable: (
    src: string,
    dest: string,
    options: Record<string, unknown>,
    callback?: (event: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void
  ) => {
    downloadAsync: () => Promise<{ status?: number } | undefined>;
    pauseAsync?: () => Promise<unknown>;
  };
  getInfoAsync: (path: string, options?: { size?: boolean }) => Promise<{ exists: boolean; size?: number }>;
  makeDirectoryAsync: (path: string, options?: { intermediates?: boolean }) => Promise<void>;
  moveAsync: (options: { from: string; to: string }) => Promise<void>;
  deleteAsync: (path: string, options?: { idempotent?: boolean }) => Promise<void>;
};

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Downloads with the file system of the phone. Each file is written to `<destination>.<job>.part`
 * and moved over the saved copy only when the manager has checked the whole song.
 */
export class ExpoDownloadAdapter implements DownloadAdapter {
  constructor(private fs: LegacyFileSystem = require("expo-file-system/legacy") as LegacyFileSystem) {}

  private activeResumables = new Map<string, { pauseAsync?: () => Promise<unknown> }>();

  private dirname(path: string) {
    const index = path.lastIndexOf("/");
    if (index <= 0) {
      return null;
    }
    return path.slice(0, index);
  }

  async download(
    sourceUrl: string,
    destinationPath: string,
    onProgress: (value0to1: number) => void,
    context?: { jobId: string; fileKind?: DownloadFileKind }
  ): Promise<DownloadResult> {
    const dir = this.dirname(destinationPath);
    if (dir) {
      await this.fs.makeDirectoryAsync(dir, { intermediates: true });
    }
    // one temporary file per job: a stopped job finishing late never touches the next one's file
    const tempPath = `${destinationPath}.${context?.jobId ?? "download"}.part`;

    let finished = false;
    const resumable = this.fs.createDownloadResumable(sourceUrl, tempPath, {}, (event) => {
      if (finished) {
        return;
      }
      const expected = event.totalBytesExpectedToWrite || 1;
      onProgress(event.totalBytesWritten / expected);
    });
    if (context?.jobId) {
      this.activeResumables.set(context.jobId, resumable);
    }

    try {
      const response = await resumable.downloadAsync();
      if (!response) {
        // stopped (paused) before the end
        throw new Error("ダウンロードが途中で止まりました。");
      }
      const info = await this.fs.getInfoAsync(tempPath, { size: true });
      return {
        tempPath,
        httpStatus: response.status,
        sizeBytes: info.exists ? info.size : undefined,
      };
    } catch (error) {
      await this.discard(tempPath).catch(() => {});
      throw error;
    } finally {
      finished = true;
      // The legacy API keeps its progress listener after the download ends (only a pause or
      // a cancel removes it); left alone, a bulk download leaves hundreds of them behind.
      (resumable as { removeSubscription?: () => void }).removeSubscription?.();
      if (context?.jobId) {
        this.activeResumables.delete(context.jobId);
      }
    }
  }

  async exists(path: string): Promise<boolean> {
    const info = await this.fs.getInfoAsync(path);
    return Boolean(info.exists);
  }

  async commit(tempPath: string, destinationPath: string) {
    // replaces the destination (the old copy stays until this moment)
    await this.fs.moveAsync({ from: tempPath, to: destinationPath });
  }

  async discard(path: string) {
    await this.fs.deleteAsync(path, { idempotent: true });
  }

  async hashFile(path: string): Promise<string | undefined> {
    const { File } = require("expo-file-system") as {
      File: new (uri: string) => { arrayBuffer(): Promise<ArrayBuffer> };
    };
    const Crypto = require("expo-crypto") as {
      digest: (algorithm: string, data: ArrayBuffer) => Promise<ArrayBuffer>;
      CryptoDigestAlgorithm: { SHA256: string };
    };
    const bytes = await new File(path).arrayBuffer();
    return toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
  }

  async cancel(jobId: string) {
    const resumable = this.activeResumables.get(jobId);
    if (!resumable?.pauseAsync) {
      return;
    }
    try {
      await resumable.pauseAsync();
    } catch {
      // ignore cancel errors
    } finally {
      this.activeResumables.delete(jobId);
    }
  }
}

/**
 * The extension of a file to save, from its URL. Only known kinds are taken; anything else
 * (or none) gives `fallback`, so a strange URL cannot choose the saved file's name.
 */
function getFileExtension(urlLike: string, fallback: string, allowed: ReadonlySet<string>) {
  let pathname: string;
  try {
    pathname = new URL(urlLike).pathname;
  } catch {
    pathname = urlLike.split("?")[0].split("#")[0];
  }
  const index = pathname.lastIndexOf(".");
  if (index < 0 || index === pathname.length - 1 || pathname.lastIndexOf("/") > index) {
    return fallback;
  }
  const ext = pathname.slice(index).toLowerCase();
  return allowed.has(ext) ? ext : fallback;
}

function normalizeProgress(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

function isDownloadJobStatus(value: unknown): value is DownloadJobStatus {
  return (
    value === "queued" ||
    value === "downloading" ||
    value === "retrying" ||
    value === "cancelled" ||
    value === "completed" ||
    value === "failed"
  );
}

function isActiveStatus(status: DownloadJobStatus) {
  return status === "queued" || status === "downloading" || status === "retrying";
}

function compactRecord<T extends string | number>(record: Record<string, T | undefined>) {
  const entries = Object.entries(record).filter(([, value]) => value !== undefined) as Array<[string, T]>;
  if (entries.length === 0) {
    return undefined;
  }
  return Object.fromEntries(entries) as Record<string, T>;
}

function normalizeHistoryData(raw: unknown, now: string): DownloadHistoryData {
  const sourceSongs =
    raw && typeof raw === "object" && "songs" in raw && raw.songs && typeof raw.songs === "object"
      ? (raw.songs as Record<string, unknown>)
      : {};
  const songs = createRecord<SongDownloadMeta>();

  for (const [songId, value] of Object.entries(sourceSongs)) {
    if (!isSafeOfflineId(songId) || !value || typeof value !== "object") {
      continue;
    }
    const record = value as Record<string, unknown>;
    const status = isDownloadJobStatus(record.status) ? record.status : "failed";
    const normalizedStatus = isActiveStatus(status) ? "failed" : status;
    const interrupted = isActiveStatus(status) ? true : Boolean(record.interrupted);
    const fallbackError = interrupted ? INTERRUPTED_ERROR_MESSAGE : undefined;

    songs[songId] = {
      songId,
      jobId: typeof record.jobId === "string" ? record.jobId : `${songId}-restored`,
      status: normalizedStatus,
      progress: normalizeProgress(record.progress),
      attempts: typeof record.attempts === "number" && Number.isFinite(record.attempts) ? record.attempts : 0,
      updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : now,
      error: typeof record.error === "string" ? record.error : fallbackError,
      interrupted,
    };
  }

  return { songs };
}

function createDefaultDownloadManager() {
  return createDownloadManager({
    adapter: new ExpoDownloadAdapter(),
    concurrency: 2,
    retryLimit: 3,
  });
}

async function defaultMeasureFileSize(path: string) {
  const fs = require("expo-file-system/legacy") as {
    getInfoAsync: (target: string, options?: { size?: boolean }) => Promise<{ exists: boolean; size?: number }>;
  };
  const info = await fs.getInfoAsync(path, { size: true });
  return info.size;
}

async function defaultGetFreeDiskBytes(): Promise<number | undefined> {
  try {
    const fs = require("expo-file-system/legacy") as { getFreeDiskStorageAsync?: () => Promise<number> };
    const free = await fs.getFreeDiskStorageAsync?.();
    return typeof free === "number" && Number.isFinite(free) ? free : undefined;
  } catch {
    return undefined;
  }
}

/** Bytes a list of songs will take: the sizes the song list gives, an estimate for the rest. */
export function estimateDownloadBytes(songs: SongManifestItem[]) {
  return songs.reduce((total, song) => {
    const sizes = [
      song.audio.vocalSizeBytes,
      song.audio.pianoSizeBytes,
      song.lyrics.sizeBytes,
      song.score.sizeBytes,
      ...(song.score.imageSizeBytes ?? []),
      ...(song.audio.vocalAlternates ?? []).map((alternate) => alternate.sizeBytes),
    ];
    // a song list without sizes (the old one): a rough estimate per song
    if (song.audio.vocalSizeBytes === undefined && song.audio.pianoSizeBytes === undefined) {
      return total + ESTIMATED_SONG_BYTES;
    }
    return total + sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
  }, 0);
}

/**
 * A file the list gives no size or hash for (the older manifest.json) may not exist on the host:
 * that list names every vocal, piano and score file, also of songs that have none. Such a file
 * may be missing; the lyrics never may.
 */
function mayBeMissing(sizeBytes: number | undefined, sha256: string | undefined) {
  return sizeBytes === undefined && sha256 === undefined;
}

function buildDownloadFiles(song: SongManifestItem, files: OfflineSongPaths): DownloadFile[] {
  // Only what the song has: the list leaves out a missing vocal, piano part or score.
  const downloadFiles: DownloadFile[] = [];
  if (song.audio.vocalMp3Url) {
    downloadFiles.push({
      kind: "vocal",
      sourceUrl: song.audio.vocalMp3Url,
      destinationPath: files.vocalAudioPath,
      sizeBytes: song.audio.vocalSizeBytes,
      sha256: song.audio.vocalSha256,
      optional: mayBeMissing(song.audio.vocalSizeBytes, song.audio.vocalSha256),
    });
  }
  if (song.audio.pianoMp3Url) {
    downloadFiles.push({
      kind: "piano",
      sourceUrl: song.audio.pianoMp3Url,
      destinationPath: files.pianoAudioPath,
      sizeBytes: song.audio.pianoSizeBytes,
      sha256: song.audio.pianoSha256,
      optional: mayBeMissing(song.audio.pianoSizeBytes, song.audio.pianoSha256),
    });
  }
  downloadFiles.push({
    kind: "lyrics",
    sourceUrl: song.lyrics.htmlUrl,
    destinationPath: files.lyricsPath,
    sizeBytes: song.lyrics.sizeBytes,
    sha256: song.lyrics.sha256,
  });
  if (song.score.pdfUrl) {
    downloadFiles.push({
      kind: "score",
      sourceUrl: song.score.pdfUrl,
      destinationPath: files.scorePath,
      sizeBytes: song.score.sizeBytes,
      sha256: song.score.sha256,
      optional: mayBeMissing(song.score.sizeBytes, song.score.sha256),
    });
  }

  // the score pages as images too: the only way to show the score offline on Android
  (song.score.imageUrls ?? []).forEach((sourceUrl, index) => {
    const destinationPath = files.scoreImagePaths?.[index];
    if (destinationPath) {
      downloadFiles.push({
        kind: "score",
        sourceUrl,
        destinationPath,
        sizeBytes: song.score.imageSizeBytes?.[index],
        sha256: song.score.imageSha256?.[index],
        optional: mayBeMissing(song.score.imageSizeBytes?.[index], song.score.imageSha256?.[index]),
      });
    }
  });

  for (const alternate of song.audio.vocalAlternates ?? []) {
    const destinationPath = files.vocalAlternatePaths?.[alternate.id];
    if (!destinationPath) {
      continue;
    }
    downloadFiles.push({
      kind: "vocal",
      sourceUrl: alternate.mp3Url,
      destinationPath,
      sizeBytes: alternate.sizeBytes,
      sha256: alternate.sha256,
      optional: mayBeMissing(alternate.sizeBytes, alternate.sha256),
    });
  }

  return downloadFiles;
}

async function buildCompletedEntry({
  song,
  files,
  now,
  measureFileSize,
}: {
  song: SongManifestItem;
  files: OfflineSongPaths;
  now: () => string;
  measureFileSize: (path: string) => Promise<number | undefined>;
}): Promise<OfflineEntry> {
  const measured = {
    vocal: await measureFileSize(files.vocalAudioPath),
    piano: await measureFileSize(files.pianoAudioPath),
    lyrics: await measureFileSize(files.lyricsPath),
    score: await measureFileSize(files.scorePath),
  };

  const sizes = compactRecord<number>({
    // only the parts the song has (a left-over file of a part it lacks does not count)
    vocal: song.audio.vocalMp3Url ? song.audio.vocalSizeBytes ?? measured.vocal : undefined,
    piano: song.audio.pianoMp3Url ? song.audio.pianoSizeBytes ?? measured.piano : undefined,
    lyrics: song.lyrics.sizeBytes ?? measured.lyrics,
    score: song.score.pdfUrl ? song.score.sizeBytes ?? measured.score : undefined,
  }) as OfflineEntry["sizes"];
  const hashes = compactRecord<string>({
    vocal: song.audio.vocalSha256,
    piano: song.audio.pianoSha256,
    lyrics: song.lyrics.sha256,
    score: song.score.sha256,
  }) as OfflineEntry["hashes"];

  return {
    songId: song.id,
    updatedAt: song.updatedAt,
    downloadedAt: now(),
    files,
    sizes,
    hashes,
  };
}

export function createDownloadService({
  offlineRepo = createOfflineRepo({}),
  manager = createDefaultDownloadManager(),
  historyStorage = new AsyncStorageDownloadHistoryStorage(),
  now = () => new Date().toISOString(),
  measureFileSize = defaultMeasureFileSize,
  getFreeDiskBytes = defaultGetFreeDiskBytes,
}: {
  offlineRepo?: OfflineRepoPort;
  manager?: ReturnType<typeof createDownloadManager>;
  historyStorage?: DownloadHistoryStorage;
  now?: () => string;
  measureFileSize?: (path: string) => Promise<number | undefined>;
  /** Free space on the phone in bytes; undefined when it cannot be told (nothing is then refused). */
  getFreeDiskBytes?: () => Promise<number | undefined>;
} = {}) {
  const listeners = new Set<(snapshot: ServiceDownloadSnapshot) => void>();
  let savedRevision = 0;
  const withRevision = (snapshot: DownloadSnapshot): ServiceDownloadSnapshot => ({ ...snapshot, savedRevision });
  const notifySavedChanged = () => {
    savedRevision += 1;
    const latest = withRevision(manager.getSnapshot());
    listeners.forEach((listener) => listener(latest));
  };
  /** Per job: the last status written down (progress alone is kept in memory only). */
  const lastSnapshotByJob = new Map<string, string>();
  /** Songs being prepared for download (not queued yet), so a second tap joins the first. */
  const preparing = new Map<string, Promise<string>>();
  let historyData: DownloadHistoryData = { songs: createRecord<SongDownloadMeta>() };

  const historyReady = (async () => {
    let loaded: unknown = null;
    try {
      loaded = await historyStorage.get();
    } catch {
      // unreadable history: start a new one
    }
    historyData = normalizeHistoryData(loaded, now());
    try {
      await historyStorage.set(historyData);
    } catch {
      // written again with the next change
    }
    // Nothing downloads before this is done, so half-written files from an app closed while
    // downloading can be removed safely.
    try {
      await offlineRepo.removeLeftoverPartialFiles?.();
    } catch {
      // tried again on the next start
    }
  })();

  /**
   * Writes the history. A failure is not fatal: what is in memory stays right and is written
   * again with the next change, so it is only kept from becoming an unhandled error.
   */
  async function persistHistory() {
    await historyReady;
    try {
      await historyStorage.set(historyData);
    } catch {
      // see above
    }
  }

  function getJobBySongId(snapshot: DownloadSnapshot, songId: string) {
    let latest: DownloadSnapshot["jobs"][number] | null = null;
    for (const job of snapshot.jobs) {
      if (job.songId === songId && (!latest || jobSequence(job.jobId) >= jobSequence(latest.jobId))) {
        latest = job;
      }
    }
    return latest;
  }

  function updateSongMetaFromJob(item: DownloadSnapshot["jobs"][number]) {
    const interrupted = item.status === "failed" ? historyData.songs[item.songId]?.interrupted : false;
    historyData.songs[item.songId] = {
      songId: item.songId,
      jobId: item.jobId,
      status: item.status,
      progress: normalizeProgress(item.progress),
      attempts: item.attempts,
      updatedAt: now(),
      error: item.error,
      interrupted,
    };
  }

  async function recordSnapshot(snapshot: DownloadSnapshot) {
    await historyReady;
    let changed = false;
    // Job numbers start again from 1 with each start of the app, so the history's job is
    // compared by number only while the manager still lists it (it is of this run).
    const listedJobIds = new Set(snapshot.jobs.map((job) => job.jobId));
    for (const item of snapshot.jobs) {
      // progress alone is kept in memory; only a change of status is worth writing down
      const fingerprint = `${item.status}:${item.attempts}:${item.error ?? ""}`;
      if (lastSnapshotByJob.get(item.jobId) === fingerprint) {
        const meta = historyData.songs[item.songId];
        if (meta && meta.jobId === item.jobId) {
          meta.progress = normalizeProgress(item.progress);
        }
        continue;
      }
      lastSnapshotByJob.set(item.jobId, fingerprint);
      // an older job of the song reporting late must not overwrite the newer one's state
      const current = historyData.songs[item.songId];
      if (
        current &&
        current.jobId !== item.jobId &&
        listedJobIds.has(current.jobId) &&
        jobSequence(current.jobId) > jobSequence(item.jobId)
      ) {
        continue;
      }
      updateSongMetaFromJob(item);
      changed = true;
    }
    // jobs the manager no longer lists need no memory here either
    if (lastSnapshotByJob.size > snapshot.jobs.length) {
      for (const jobId of [...lastSnapshotByJob.keys()]) {
        if (!listedJobIds.has(jobId)) {
          lastSnapshotByJob.delete(jobId);
        }
      }
    }

    if (changed) {
      await persistHistory();
    }
  }

  // notices are handled one after another, in the order they came
  let recording: Promise<void> = Promise.resolve();
  manager.subscribe((snapshot) => {
    recording = recording.then(() => recordSnapshot(snapshot)).catch(() => {});
  });

  async function prepareAndEnqueue(song: SongManifestItem) {
    await historyReady;
    const files = await offlineRepo.prepareSongPaths(song.id, {
      vocalExt: getFileExtension(song.audio.vocalMp3Url ?? "", ".mp3", AUDIO_EXTENSIONS),
      pianoExt: getFileExtension(song.audio.pianoMp3Url ?? "", ".mp3", AUDIO_EXTENSIONS),
      vocalAlternateExtById: Object.fromEntries(
        (song.audio.vocalAlternates ?? []).map((alternate) => [
          alternate.id,
          getFileExtension(alternate.mp3Url, ".mp3", AUDIO_EXTENSIONS),
        ])
      ),
      scoreImageExts: (song.score.imageUrls ?? []).map((url) => getFileExtension(url, ".png", IMAGE_EXTENSIONS)),
    });
    const active = getJobBySongId(manager.getSnapshot(), song.id);
    if (active && isActiveStatus(active.status)) {
      return active.jobId;
    }
    return manager.enqueue({
      songId: song.id,
      files: buildDownloadFiles(song, files),
      // The song is recorded as saved before the job counts as completed; if recording fails,
      // the job fails (it used to say "completed" with nothing recorded).
      finalize: async () => {
        const entry = await buildCompletedEntry({ song, files, now, measureFileSize });
        await offlineRepo.upsertEntry(entry);
        // the "completed" notice that follows carries the new revision, so screens re-read
        savedRevision += 1;
      },
    });
  }

  /**
   * Queues a song. A song that is already waiting or downloading is not queued again (two
   * jobs would write the same files); the call gives the running job's id instead.
   */
  const downloadSong = (song: SongManifestItem): Promise<string> => {
    if (!isSafeOfflineId(song.id)) {
      return Promise.reject(new Error("この曲は保存できません（曲の ID が正しくありません）。"));
    }
    const active = getJobBySongId(manager.getSnapshot(), song.id);
    if (active && isActiveStatus(active.status)) {
      return Promise.resolve(active.jobId);
    }
    const pending = preparing.get(song.id);
    if (pending) {
      return pending;
    }
    const run = prepareAndEnqueue(song);
    preparing.set(song.id, run);
    const forget = () => {
      if (preparing.get(song.id) === run) {
        preparing.delete(song.id);
      }
    };
    run.then(forget, forget);
    return run;
  };

  async function downloadSongsBulk(
    songs: SongManifestItem[],
    options?: { includeAlreadyDownloaded?: boolean }
  ) {
    await historyReady;
    const includeAlreadyDownloaded = Boolean(options?.includeAlreadyDownloaded);
    const existingEntries = new Map(
      (await offlineRepo.listEntries()).map((entry) => [entry.songId, entry] as const)
    );
    const snapshot = manager.getSnapshot();

    const targets: SongManifestItem[] = [];
    const songIds = new Set<string>();
    for (const song of songs) {
      // a song that cannot be saved is left out, instead of stopping the songs after it
      if (songIds.has(song.id) || !isSafeOfflineId(song.id)) {
        continue;
      }
      songIds.add(song.id);
      const latestJob = getJobBySongId(snapshot, song.id);
      if ((latestJob && isActiveStatus(latestJob.status)) || preparing.has(song.id)) {
        continue;
      }
      const entry = existingEntries.get(song.id);
      // saved and nothing newer to fetch (also catches saves made before score images existed)
      const alreadyDownloaded = Boolean(entry && !hasSongUpdate(song, entry));
      if (!includeAlreadyDownloaded && alreadyDownloaded) {
        continue;
      }
      targets.push(song);
    }

    if (targets.length > 0) {
      const free = await getFreeDiskBytes().catch(() => undefined);
      const required = estimateDownloadBytes(targets) + FREE_SPACE_RESERVE_BYTES;
      if (free !== undefined && free < required) {
        throw new InsufficientStorageError(required, free, targets.length);
      }
    }

    const jobIds: string[] = [];
    for (const song of targets) {
      jobIds.push(await downloadSong(song));
    }
    return jobIds;
  }

  function cancelBulkDownloads(songIds?: string[]) {
    const filter = songIds ? new Set(songIds) : null;
    let cancelled = 0;
    for (const job of manager.getSnapshot().jobs) {
      if (!isActiveStatus(job.status)) {
        continue;
      }
      if (filter && !filter.has(job.songId)) {
        continue;
      }
      manager.cancel(job.jobId);
      cancelled += 1;
    }
    return cancelled;
  }

  async function retryFailedBulkDownloads(songs: SongManifestItem[]) {
    await historyReady;
    const retriedJobIds: string[] = [];
    const seen = new Set<string>();

    for (const song of songs) {
      if (seen.has(song.id)) {
        continue;
      }
      seen.add(song.id);
      const meta = historyData.songs[song.id];
      if (!meta) {
        continue;
      }
      if (meta.status !== "failed" && meta.status !== "cancelled") {
        continue;
      }
      retriedJobIds.push(await downloadSong(song));
    }

    return retriedJobIds;
  }

  function getBulkDownloadProgress(songIds?: string[]): BulkDownloadProgress {
    const filter = songIds ? new Set(songIds) : null;
    const latestBySongId = new Map<string, DownloadSnapshot["jobs"][number]>();
    for (const job of manager.getSnapshot().jobs) {
      if (filter && !filter.has(job.songId)) {
        continue;
      }
      const known = latestBySongId.get(job.songId);
      if (!known || jobSequence(job.jobId) >= jobSequence(known.jobId)) {
        latestBySongId.set(job.songId, job);
      }
    }

    let queued = 0;
    let downloading = 0;
    let completed = 0;
    let failed = 0;
    let cancelled = 0;
    let progressTotal = 0;

    for (const job of latestBySongId.values()) {
      progressTotal += normalizeProgress(job.progress);
      if (job.status === "queued") {
        queued += 1;
      } else if (job.status === "downloading" || job.status === "retrying") {
        downloading += 1;
      } else if (job.status === "completed") {
        completed += 1;
      } else if (job.status === "failed") {
        failed += 1;
      } else if (job.status === "cancelled") {
        cancelled += 1;
      }
    }

    const total = latestBySongId.size;
    return {
      total,
      queued,
      downloading,
      completed,
      failed,
      cancelled,
      progress: total > 0 ? Math.round(progressTotal / total) : 0,
    };
  }

  /** The saved files of a song that are really on the phone; null when it is not saved. */
  async function getUsableOfflineFiles(songId: string): Promise<UsableOfflineFiles | null> {
    if (offlineRepo.getUsableFiles) {
      return offlineRepo.getUsableFiles(songId);
    }
    const entry = await offlineRepo.getEntry(songId);
    return entry ? { songId: entry.songId, ...entry.files } : null;
  }

  return {
    subscribe: (listener: (snapshot: ServiceDownloadSnapshot) => void) => {
      listeners.add(listener);
      const unsubscribe = manager.subscribe((snapshot) => listener(withRevision(snapshot)));
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    },
    getSnapshot: () => withRevision(manager.getSnapshot()),
    getJobBySongId,
    listOfflineEntries: () => offlineRepo.listEntries(),
    getOfflineEntry: (songId: string) => offlineRepo.getEntry(songId),
    getUsableOfflineFiles,
    getSongDownloadMeta: async (songId: string) => {
      await historyReady;
      return historyData.songs[songId] ?? null;
    },
    listDownloadMetas: async () => {
      await historyReady;
      return Object.values(historyData.songs);
    },
    clearSongDownloadMeta: async (songId: string) => {
      await historyReady;
      if (!historyData.songs[songId]) {
        return;
      }
      delete historyData.songs[songId];
      await persistHistory();
    },
    deleteSong: async (songId: string) => {
      await offlineRepo.deleteEntry(songId, { deleteFiles: true });
      await historyReady;
      if (historyData.songs[songId]) {
        delete historyData.songs[songId];
        await persistHistory();
      }
      notifySavedChanged();
    },
    cancelSongDownload: (songId: string) => {
      const job = getJobBySongId(manager.getSnapshot(), songId);
      if (!job) {
        return;
      }
      if (isActiveStatus(job.status)) {
        manager.cancel(job.jobId);
      }
    },
    retrySongDownload: (song: SongManifestItem) => downloadSong(song),
    downloadSongsBulk,
    cancelBulkDownloads,
    retryFailedBulkDownloads,
    getBulkDownloadProgress,
    downloadSong,
  };
}

export const downloadService = createDownloadService();

export type DownloadService = ReturnType<typeof createDownloadService>;

import { z } from "zod";

import { compareSongIds } from "../../domain/songIdOrder";

const OFFLINE_STORAGE_KEY = "offline_entries_v1";
/** Saved text that could not be read is kept here (the latest one), so it is never just lost. */
const OFFLINE_BROKEN_STORAGE_KEY = "offline_entries_v1_broken";

/**
 * Song ids and alternate ids end up in file names on the phone. Only these characters are
 * allowed, so an id such as "../x" can never point outside the folder of saved songs.
 */
const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const MAX_ID_LENGTH = 64;

export function isSafeOfflineId(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_ID_LENGTH && SAFE_ID_PATTERN.test(value);
}

export type OfflineSongPaths = {
  vocalAudioPath: string;
  pianoAudioPath: string;
  lyricsPath: string;
  scorePath: string;
  /**
   * The score as page images, one file per page. Android's WebView cannot show a PDF,
   * so the app draws the score from these. Missing in entries saved before they were added.
   */
  scoreImagePaths?: string[];
  vocalAlternatePaths?: Record<string, string>;
};
type AudioExtensions = {
  vocalExt?: string;
  pianoExt?: string;
  vocalAlternateExtById?: Record<string, string | undefined>;
  /** One extension per score page image, in page order. */
  scoreImageExts?: string[];
};

export type OfflineEntry = {
  songId: string;
  updatedAt: string;
  version?: string;
  files: OfflineSongPaths;
  downloadedAt: string;
  sizes?: Partial<Record<"vocal" | "piano" | "lyrics" | "score", number>>;
  hashes?: Partial<Record<"vocal" | "piano" | "lyrics" | "score", string>>;
};

/**
 * The saved files of a song that are really on the phone. A file that is gone is left out,
 * so the caller uses the online copy instead. Score page images count only when every page
 * is there.
 */
export type UsableOfflineFiles = {
  songId: string;
  vocalAudioPath?: string;
  pianoAudioPath?: string;
  lyricsPath?: string;
  scorePath?: string;
  scoreImagePaths?: string[];
  vocalAlternatePaths?: Record<string, string>;
};

export interface OfflineStorage {
  /** The saved text, or null when nothing is saved yet. */
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  /** Keeps text that could not be read under another key before it is replaced. */
  keepBroken(text: string): Promise<void>;
}

export interface OfflineFileSystem {
  ensureDir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  delete(path: string): Promise<void>;
  /** File names in a folder (none when the folder is missing). */
  list?(dir: string): Promise<string[]>;
}

class AsyncStorageOfflineStorage implements OfflineStorage {
  private getStorage() {
    return require("@react-native-async-storage/async-storage")
      .default as {
      getItem: (key: string) => Promise<string | null>;
      setItem: (key: string, value: string) => Promise<void>;
    };
  }

  async read(): Promise<string | null> {
    return this.getStorage().getItem(OFFLINE_STORAGE_KEY);
  }

  async write(text: string): Promise<void> {
    await this.getStorage().setItem(OFFLINE_STORAGE_KEY, text);
  }

  async keepBroken(text: string): Promise<void> {
    await this.getStorage().setItem(OFFLINE_BROKEN_STORAGE_KEY, text);
  }
}

class ExpoOfflineFileSystem implements OfflineFileSystem {
  private fs = require("expo-file-system/legacy") as {
    getInfoAsync: (path: string) => Promise<{ exists: boolean }>;
    makeDirectoryAsync: (path: string, options?: { intermediates?: boolean }) => Promise<void>;
    deleteAsync: (path: string, options?: { idempotent?: boolean }) => Promise<void>;
    readDirectoryAsync: (path: string) => Promise<string[]>;
  };

  async ensureDir(path: string): Promise<void> {
    await this.fs.makeDirectoryAsync(path, { intermediates: true });
  }

  async exists(path: string): Promise<boolean> {
    const info = await this.fs.getInfoAsync(path);
    return Boolean(info.exists);
  }

  async delete(path: string): Promise<void> {
    await this.fs.deleteAsync(path, { idempotent: true });
  }

  async list(dir: string): Promise<string[]> {
    if (!(await this.exists(dir))) {
      return [];
    }
    return this.fs.readDirectoryAsync(dir);
  }
}

export class InMemoryOfflineStorage implements OfflineStorage {
  text: string | null = null;
  broken: string | null = null;

  async read(): Promise<string | null> {
    return this.text;
  }

  async write(text: string): Promise<void> {
    this.text = text;
  }

  async keepBroken(text: string): Promise<void> {
    this.broken = text;
  }
}

function normalizeDir(path: string) {
  return path.endsWith("/") ? path.slice(0, -1) : path;
}

const EXTENSION_PATTERN = /^\.[a-z0-9]{1,5}$/;

function normalizeExtension(value: string | undefined, fallback: string) {
  if (!value) {
    return fallback;
  }
  const withDot = (value.startsWith(".") ? value : `.${value}`).toLowerCase();
  return EXTENSION_PATTERN.test(withDot) ? withDot : fallback;
}

const TOP_FOLDERS = new Set(["audio", "lyrics", "score"]);
const PATH_SEGMENT_PATTERN = /^[A-Za-z0-9_.-]+$/;

/** A path inside the folder of saved songs, such as "audio/vocal/m45.mp3"; null for anything else. */
function checkRelativePath(path: string): string | null {
  const segments = path.split("/");
  if (segments.length < 2 || segments.length > 3 || !TOP_FOLDERS.has(segments[0])) {
    return null;
  }
  const valid = segments.every(
    (segment) => PATH_SEGMENT_PATTERN.test(segment) && segment !== "." && segment !== ".."
  );
  return valid ? path : null;
}

function createPathBuilder(rootDir: string) {
  const root = normalizeDir(rootDir);
  const audio = `${root}/audio`;

  /**
   * What is saved for a path: the part below the folder of saved songs. iOS moves the app's
   * folder when the app is updated, so a full path saved earlier stops working; the full path
   * is made again from today's folder when the entry is read. Full paths saved by earlier
   * versions are cut down the same way, at their ".../offline/" folder.
   */
  const toStored = (path: string): string | null => {
    if (path.startsWith(`${root}/`)) {
      return checkRelativePath(path.slice(root.length + 1));
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("/")) {
      const marker = "/offline/";
      const index = path.lastIndexOf(marker);
      return index >= 0 ? checkRelativePath(path.slice(index + marker.length)) : null;
    }
    return checkRelativePath(path);
  };

  return {
    root,
    dirs: {
      root,
      audio,
      vocal: `${audio}/vocal`,
      piano: `${audio}/piano`,
      lyrics: `${root}/lyrics`,
      score: `${root}/score`,
    },
    toStored,
    resolve: (stored: string) => `${root}/${stored}`,
    songPaths: (songId: string, extensions: AudioExtensions = {}): OfflineSongPaths => {
      if (!isSafeOfflineId(songId)) {
        throw new Error("この曲は保存できません（曲の ID が正しくありません）。");
      }
      const vocalAlternatePaths = Object.fromEntries(
        Object.entries(extensions.vocalAlternateExtById ?? {})
          .filter(([alternateId]) => isSafeOfflineId(alternateId))
          .map(([alternateId, ext]) => [
            alternateId,
            `${audio}/vocal/${songId}__alt-${alternateId}${normalizeExtension(ext, ".mp3")}`,
          ])
      );
      return {
        vocalAudioPath: `${audio}/vocal/${songId}${normalizeExtension(extensions.vocalExt, ".mp3")}`,
        pianoAudioPath: `${audio}/piano/${songId}${normalizeExtension(extensions.pianoExt, ".mp3")}`,
        lyricsPath: `${root}/lyrics/${songId}.html`,
        scorePath: `${root}/score/${songId}.pdf`,
        scoreImagePaths:
          extensions.scoreImageExts && extensions.scoreImageExts.length > 0
            ? extensions.scoreImageExts.map(
                (ext, index) => `${root}/score/${songId}-p${index + 1}${normalizeExtension(ext, ".png")}`
              )
            : undefined,
        vocalAlternatePaths: Object.keys(vocalAlternatePaths).length > 0 ? vocalAlternatePaths : undefined,
      };
    },
  };
}

type PathBuilder = ReturnType<typeof createPathBuilder>;

const StoredPathSchema = z.string().min(1).max(1000);
const StoredEntrySchema = z.object({
  songId: z.string(),
  updatedAt: z.string(),
  version: z.string().optional(),
  downloadedAt: z.string(),
  files: z.object({
    vocalAudioPath: StoredPathSchema,
    pianoAudioPath: StoredPathSchema,
    lyricsPath: StoredPathSchema,
    scorePath: StoredPathSchema,
    scoreImagePaths: z.array(StoredPathSchema).optional(),
    vocalAlternatePaths: z.record(z.string(), StoredPathSchema).optional(),
  }),
  sizes: z
    .object({
      vocal: z.number().optional(),
      piano: z.number().optional(),
      lyrics: z.number().optional(),
      score: z.number().optional(),
    })
    .optional(),
  hashes: z
    .object({
      vocal: z.string().optional(),
      piano: z.string().optional(),
      lyrics: z.string().optional(),
      score: z.string().optional(),
    })
    .optional(),
});

/**
 * Turns the paths of an entry into another form (full → stored, or stored → full). Returns
 * null when any path cannot be turned, so a broken entry is never half used.
 */
function mapEntryPaths(entry: OfflineEntry, mapPath: (path: string) => string | null): OfflineEntry | null {
  const files = entry.files;
  const vocalAudioPath = mapPath(files.vocalAudioPath);
  const pianoAudioPath = mapPath(files.pianoAudioPath);
  const lyricsPath = mapPath(files.lyricsPath);
  const scorePath = mapPath(files.scorePath);
  if (!vocalAudioPath || !pianoAudioPath || !lyricsPath || !scorePath) {
    return null;
  }
  let scoreImagePaths: string[] | undefined;
  if (files.scoreImagePaths) {
    scoreImagePaths = [];
    for (const path of files.scoreImagePaths) {
      const mapped = mapPath(path);
      if (!mapped) {
        return null;
      }
      scoreImagePaths.push(mapped);
    }
  }
  let vocalAlternatePaths: Record<string, string> | undefined;
  if (files.vocalAlternatePaths) {
    vocalAlternatePaths = {};
    for (const [alternateId, path] of Object.entries(files.vocalAlternatePaths)) {
      const mapped = mapPath(path);
      if (!isSafeOfflineId(alternateId) || !mapped) {
        return null;
      }
      vocalAlternatePaths[alternateId] = mapped;
    }
  }
  return {
    ...entry,
    files: {
      vocalAudioPath,
      pianoAudioPath,
      lyricsPath,
      scorePath,
      ...(scoreImagePaths ? { scoreImagePaths } : {}),
      ...(vocalAlternatePaths ? { vocalAlternatePaths } : {}),
    },
  };
}

type LoadedEntries = {
  /** Entries with stored (relative) paths, by song id. */
  entries: Map<string, OfflineEntry>;
  /** The saved text, when some or all of it could not be used. */
  brokenText: string | null;
};

/**
 * Reads the saved text entry by entry. Text that is not JSON, or entries that are not
 * complete (no files, a path outside the saved songs' folder, an id that does not match),
 * are left out and reported, instead of breaking every read that follows.
 */
function parseStoredEntries(text: string | null, paths: PathBuilder): LoadedEntries {
  const entries = new Map<string, OfflineEntry>();
  if (!text) {
    return { entries, brokenText: null };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { entries, brokenText: text };
  }
  const source =
    data && typeof data === "object" && "entries" in data ? (data as { entries: unknown }).entries : undefined;
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return { entries, brokenText: text };
  }
  let dropped = false;
  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    const parsed = StoredEntrySchema.safeParse(value);
    if (!parsed.success || parsed.data.songId !== key || !isSafeOfflineId(key)) {
      dropped = true;
      continue;
    }
    const stored = mapEntryPaths(parsed.data as OfflineEntry, paths.toStored);
    if (!stored) {
      dropped = true;
      continue;
    }
    entries.set(key, stored);
  }
  return { entries, brokenText: dropped ? text : null };
}

function serializeEntries(entries: Map<string, OfflineEntry>) {
  return JSON.stringify({ entries: Object.fromEntries(entries) });
}

export function getDefaultOfflineRootDir() {
  const legacyFs = require("expo-file-system/legacy") as {
    documentDirectory?: string;
  };
  const documentDirectory = legacyFs.documentDirectory ?? "file:///";
  return `${normalizeDir(documentDirectory)}/offline`;
}

export function createOfflineRepo({
  rootDir = getDefaultOfflineRootDir(),
  storage = new AsyncStorageOfflineStorage(),
  fileSystem = new ExpoOfflineFileSystem(),
}: {
  rootDir?: string;
  storage?: OfflineStorage;
  fileSystem?: OfflineFileSystem;
}) {
  const pathBuilder = createPathBuilder(rootDir);

  /**
   * Changes are made one at a time. Two songs finishing together used to read the same
   * list, each add their own entry and write it back, and the second write lost the first.
   */
  let writeQueue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = writeQueue.then(task, task);
    writeQueue = run.catch(() => undefined);
    return run;
  }

  async function load() {
    return parseStoredEntries(await storage.read(), pathBuilder);
  }

  /** For a change: what is saved, with broken text kept aside first (a failure stops the change). */
  async function loadForChange() {
    const loaded = await load();
    if (loaded.brokenText !== null) {
      await storage.keepBroken(loaded.brokenText);
    }
    return loaded.entries;
  }

  async function write(entries: Map<string, OfflineEntry>) {
    await storage.write(serializeEntries(entries));
  }

  /** For reading: never throws; broken text is kept aside and replaced by what could be read. */
  async function loadForRead(): Promise<Map<string, OfflineEntry>> {
    let loaded: LoadedEntries;
    try {
      loaded = await load();
    } catch {
      return new Map();
    }
    if (loaded.brokenText !== null) {
      void serial(async () => {
        const again = await load();
        if (again.brokenText !== null) {
          await storage.keepBroken(again.brokenText);
          await write(again.entries);
        }
      }).catch(() => {});
    }
    return loaded.entries;
  }

  const toFull = (entry: OfflineEntry) => mapEntryPaths(entry, (path) => pathBuilder.resolve(path));

  async function getEntry(songId: string): Promise<OfflineEntry | null> {
    const stored = (await loadForRead()).get(songId);
    return stored ? toFull(stored) : null;
  }

  async function existing(path: string | undefined) {
    if (!path) {
      return undefined;
    }
    try {
      return (await fileSystem.exists(path)) ? path : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    rootDir: pathBuilder.root,
    prepareSongPaths: async (songId: string, extensions: AudioExtensions = {}) => {
      const paths = pathBuilder.songPaths(songId, extensions);
      await fileSystem.ensureDir(pathBuilder.dirs.root);
      await fileSystem.ensureDir(pathBuilder.dirs.audio);
      await fileSystem.ensureDir(pathBuilder.dirs.vocal);
      await fileSystem.ensureDir(pathBuilder.dirs.piano);
      await fileSystem.ensureDir(pathBuilder.dirs.lyrics);
      await fileSystem.ensureDir(pathBuilder.dirs.score);
      return paths;
    },
    upsertEntry: (entry: OfflineEntry) =>
      serial(async () => {
        if (!isSafeOfflineId(entry.songId)) {
          throw new Error("この曲は保存できません（曲の ID が正しくありません）。");
        }
        const stored = mapEntryPaths(entry, pathBuilder.toStored);
        if (!stored) {
          throw new Error("保存先のファイルの場所が正しくありません。");
        }
        const entries = await loadForChange();
        entries.set(entry.songId, stored);
        await write(entries);
      }),
    getEntry,
    /** The entry's files that are really on the phone (null when the song is not saved). */
    getUsableFiles: async (songId: string): Promise<UsableOfflineFiles | null> => {
      const entry = await getEntry(songId);
      if (!entry) {
        return null;
      }
      const files = entry.files;
      const [vocalAudioPath, pianoAudioPath, lyricsPath, scorePath, images, alternates] = await Promise.all([
        existing(files.vocalAudioPath),
        existing(files.pianoAudioPath),
        existing(files.lyricsPath),
        existing(files.scorePath),
        Promise.all((files.scoreImagePaths ?? []).map(existing)),
        Promise.all(
          Object.entries(files.vocalAlternatePaths ?? {}).map(
            async ([alternateId, path]) => [alternateId, await existing(path)] as const
          )
        ),
      ]);
      const scoreImagePaths = images.length > 0 && images.every(Boolean) ? (images as string[]) : undefined;
      const presentAlternates = alternates.filter((item): item is readonly [string, string] => Boolean(item[1]));
      return {
        songId: entry.songId,
        vocalAudioPath,
        pianoAudioPath,
        lyricsPath,
        scorePath,
        scoreImagePaths,
        vocalAlternatePaths: presentAlternates.length > 0 ? Object.fromEntries(presentAlternates) : undefined,
      };
    },
    listEntries: async () => {
      const entries = await loadForRead();
      return [...entries.values()]
        .map(toFull)
        .filter((entry): entry is OfflineEntry => entry !== null)
        .sort((left, right) => compareSongIds(left.songId, right.songId));
    },
    deleteEntry: (songId: string, options: { deleteFiles?: boolean } = { deleteFiles: true }) =>
      serial(async () => {
        const entries = await loadForChange();
        const stored = entries.get(songId);
        if (!stored) {
          return;
        }
        const current = toFull(stored);
        if (current && options.deleteFiles !== false) {
          const files = [
            current.files.vocalAudioPath,
            current.files.pianoAudioPath,
            current.files.lyricsPath,
            current.files.scorePath,
            ...(current.files.scoreImagePaths ?? []),
            ...Object.values(current.files.vocalAlternatePaths ?? {}),
          ];

          for (const path of files) {
            if (await fileSystem.exists(path)) {
              await fileSystem.delete(path);
            }
          }
        }

        entries.delete(songId);
        await write(entries);
      }),
    /**
     * Removes half-written downloads (`*.part`) left by an app that was closed while
     * downloading. Call only while no download is running.
     */
    removeLeftoverPartialFiles: async () => {
      if (!fileSystem.list) {
        return 0;
      }
      let removed = 0;
      const dirs = [pathBuilder.dirs.vocal, pathBuilder.dirs.piano, pathBuilder.dirs.lyrics, pathBuilder.dirs.score];
      for (const dir of dirs) {
        const names = await fileSystem.list(dir);
        for (const name of names) {
          if (name.endsWith(".part") && PATH_SEGMENT_PATTERN.test(name)) {
            await fileSystem.delete(`${dir}/${name}`);
            removed += 1;
          }
        }
      }
      return removed;
    },
  };
}

export type OfflineRepo = ReturnType<typeof createOfflineRepo>;

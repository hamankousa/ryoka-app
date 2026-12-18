import { Platform } from "react-native";

import { SongManifestItem } from "../../domain/manifest";

export const LYRICS_OFFLINE_MESSAGE =
  "電波がないため歌詞を読み込めません。通信できる場所で開くか、この曲をダウンロードしておいてください。";

export const LYRICS_TIMEOUT_MESSAGE =
  "歌詞の読み込みに時間がかかりすぎました。電波の良い場所で開き直すか、この曲をダウンロードしておいてください。";

/** How long to wait for the content site before giving up (a stalled connection never ends by itself). */
export const LYRICS_TIMEOUT_MS = 10_000;

type FetchedText = { ok: boolean; status: number; text: () => Promise<string> };

type Deps = {
  /** The saved lyrics file of a downloaded song, if any. */
  getOfflineLyricsPath: (songId: string) => Promise<string | undefined>;
  readFile: (path: string) => Promise<string>;
  fetchText: (url: string, init: { signal: AbortSignal }) => Promise<FetchedText>;
  platformOs: string;
  timeoutMs: number;
  /** Aborted by the caller when the result is no longer wanted (another song was opened). */
  signal?: AbortSignal;
};

function defaultDeps(): Deps {
  return {
    getOfflineLyricsPath: async (songId) => {
      // required lazily: the download service pulls in the file system and storage
      const { downloadService } = require("../download/downloadService") as typeof import("../download/downloadService");
      const entry = await downloadService.getOfflineEntry(songId);
      return entry?.files.lyricsPath;
    },
    readFile: async (path) => {
      const fs = require("expo-file-system/legacy") as { readAsStringAsync: (p: string) => Promise<string> };
      return fs.readAsStringAsync(path);
    },
    fetchText: (url, init) => fetch(url, init),
    platformOs: Platform.OS,
    timeoutMs: LYRICS_TIMEOUT_MS,
  };
}

function abortError() {
  const error = new Error("The lyrics are no longer wanted.");
  error.name = "AbortError";
  return error;
}

/** True for the rejection of a load its caller cancelled: nothing to show for it. */
export function isLyricsLoadAborted(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

class LyricsStatusError extends Error {}

/**
 * A song's lyrics page as HTML text: the downloaded copy when there is one, otherwise from the
 * content site. Throws an Error with a message for the reader when neither can be had, and an
 * AbortError (see isLyricsLoadAborted) when the caller's signal was aborted.
 *
 * Reading the text (instead of pointing a WebView at the file) is what makes downloaded lyrics
 * show on Android, whose WebView refuses to open files on the phone.
 */
export async function loadLyricsHtml(song: SongManifestItem, deps: Partial<Deps> = {}): Promise<string> {
  const { getOfflineLyricsPath, readFile, fetchText, platformOs, timeoutMs, signal } = { ...defaultDeps(), ...deps };

  if (signal?.aborted) {
    throw abortError();
  }

  if (platformOs !== "web") {
    try {
      const path = await getOfflineLyricsPath(song.id);
      if (path) {
        const html = await readFile(path);
        if (html.trim().length > 0) {
          return html;
        }
      }
    } catch {
      // the saved copy is missing or unreadable: try online
    }
    if (signal?.aborted) {
      throw abortError();
    }
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort);

  const work = (async () => {
    const response = await fetchText(song.lyrics.htmlUrl, { signal: controller.signal });
    if (!response.ok) {
      throw new LyricsStatusError(`歌詞を読み込めませんでした（${response.status}）。時間をおいて開き直してください。`);
    }
    return response.text();
  })();
  // A fetch that ignores the signal must still give up at the limit.
  const stopped = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(abortError()));
  });
  work.catch(() => undefined);
  stopped.catch(() => undefined);

  try {
    return await Promise.race([work, stopped]);
  } catch (error) {
    if (timedOut) {
      throw new Error(LYRICS_TIMEOUT_MESSAGE);
    }
    if (signal?.aborted) {
      throw abortError();
    }
    if (error instanceof LyricsStatusError) {
      throw new Error(error.message);
    }
    throw new Error(LYRICS_OFFLINE_MESSAGE);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

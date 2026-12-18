import { useEffect, useMemo, useRef, useState } from "react";

import { SongManifestItem } from "../../domain/manifest";
import { isLyricsLoadAborted, loadLyricsHtml } from "./loadLyricsHtml";

export type LyricsHtmlState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; html: string }
  | { status: "error"; message: string };

type Result = { key: string; html?: string; message?: string };

const NONE: LyricsHtmlState = { status: "none" };
const LOADING: LyricsHtmlState = { status: "loading" };

function songKey(song: SongManifestItem | null | undefined) {
  return song ? `${song.id}\n${song.lyrics.htmlUrl}` : "";
}

/**
 * The lyrics of `song` (the saved copy once downloaded, else online), never another song's:
 * a result is kept with the song it was asked for and only shown while that song is still the
 * one asked about, and the request for a song no longer wanted is cancelled.
 *
 * Changing `refreshKey` loads the same song again; lyrics already shown stay up meanwhile,
 * an error gives way to "loading".
 */
export function useLyricsHtml(
  song: SongManifestItem | null | undefined,
  refreshKey?: unknown,
  load: typeof loadLyricsHtml = loadLyricsHtml
): LyricsHtmlState {
  const [result, setResult] = useState<Result | null>(null);
  const key = songKey(song);
  const latest = useRef({ song, load });
  latest.current = { song, load };

  useEffect(() => {
    const current = latest.current.song;
    if (!current) {
      return undefined;
    }
    const controller = new AbortController();
    setResult((previous) => (previous?.key === key && previous.html !== undefined ? previous : null));
    latest.current
      .load(current, { signal: controller.signal })
      .then(
        (html) => {
          if (!controller.signal.aborted) {
            setResult({ key, html });
          }
        },
        (error: unknown) => {
          if (controller.signal.aborted || isLyricsLoadAborted(error)) {
            return;
          }
          setResult({ key, message: error instanceof Error ? error.message : "歌詞の読み込みに失敗しました。" });
        }
      );
    return () => controller.abort();
  }, [key, refreshKey]);

  const hasSong = Boolean(song);
  return useMemo<LyricsHtmlState>(() => {
    if (!hasSong) {
      return NONE;
    }
    if (result?.key !== key) {
      return LOADING;
    }
    if (result.html !== undefined) {
      return { status: "ready", html: result.html };
    }
    return { status: "error", message: result.message ?? "歌詞の読み込みに失敗しました。" };
  }, [hasSong, key, result]);
}

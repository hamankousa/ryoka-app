import { SongManifestItem } from "../../domain/manifest";

export type OfflineScoreEntry = {
  songId: string;
  scorePath?: string;
};

/** The score PDF to show: the saved copy, else online. Undefined when the song has no PDF. */
export function resolveScoreSource(song: SongManifestItem, offline?: OfflineScoreEntry): string | undefined {
  if (!song.score.pdfUrl) {
    return undefined;
  }
  if (offline && offline.songId === song.id && offline.scorePath) {
    return offline.scorePath;
  }
  return song.score.pdfUrl;
}

/**
 * The score page images to draw: the saved copies when the song was downloaded with them,
 * otherwise the ones online. Saved copies only count when there is one for every page
 * (entries saved before images were downloaded have none).
 */
export function resolveScorePages(
  song: SongManifestItem,
  offline?: { songId: string; scoreImagePaths?: string[] } | null
): string[] {
  const online = song.score.imageUrls ?? [];
  const saved = offline && offline.songId === song.id ? offline.scoreImagePaths : undefined;
  if (saved && saved.length > 0 && saved.length === online.length) {
    return saved;
  }
  return online;
}

/**
 * How the score screen shows a song's score:
 * - "none": the song has no score.
 * - "pages": its page images (phones always; the web only when there is no PDF).
 * - "pdf": the PDF itself (the browser's viewer on the web, the iPhone's WebView).
 * - "browser": Android without page images: its WebView cannot show a PDF, so the reader
 *   opens it in the browser. No outside viewer service is used.
 */
export type ScoreDisplay = "none" | "pages" | "pdf" | "browser";

export function chooseScoreDisplay(
  song: SongManifestItem,
  { platformOs, pageCount }: { platformOs: string; pageCount: number }
): ScoreDisplay {
  const hasPdf = Boolean(song.score.pdfUrl);
  if (pageCount > 0 && (platformOs !== "web" || !hasPdf)) {
    return "pages";
  }
  if (!hasPdf) {
    return "none";
  }
  return platformOs === "android" ? "browser" : "pdf";
}

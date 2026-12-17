import { SongManifestItem } from "../../domain/manifest";

export type OfflineScoreEntry = {
  songId: string;
  scorePath?: string;
};

export function resolveScoreSource(song: SongManifestItem, offline?: OfflineScoreEntry) {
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

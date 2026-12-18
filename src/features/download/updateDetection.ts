import { SongManifestItem } from "../../domain/manifest";
import { OfflineEntry } from "../offline/offlineRepo";

function hasNewerTimestamp(song: SongManifestItem, entry: OfflineEntry) {
  const remote = new Date(song.updatedAt).getTime();
  const local = new Date(entry.updatedAt).getTime();
  if (Number.isNaN(remote) || Number.isNaN(local)) {
    return false;
  }
  return remote > local;
}

function differsByHash(song: SongManifestItem, entry: OfflineEntry) {
  const offline = entry.hashes;
  if (!offline) {
    return false;
  }

  const checks: Array<[string | undefined, string | undefined]> = [
    [song.audio.vocalSha256, offline.vocal],
    [song.audio.pianoSha256, offline.piano],
    [song.lyrics.sha256, offline.lyrics],
    [song.score.sha256, offline.score],
  ];

  return checks.some(([remote, local]) => remote !== undefined && local !== undefined && remote !== local);
}

function differsBySize(song: SongManifestItem, entry: OfflineEntry) {
  const offline = entry.sizes;
  if (!offline) {
    return false;
  }

  const checks: Array<[number | undefined, number | undefined]> = [
    [song.audio.vocalSizeBytes, offline.vocal],
    [song.audio.pianoSizeBytes, offline.piano],
    [song.lyrics.sizeBytes, offline.lyrics],
    [song.score.sizeBytes, offline.score],
  ];

  return checks.some(([remote, local]) => remote !== undefined && local !== undefined && remote !== local);
}

/**
 * Songs saved before the score was also saved as page images have none, and Android can only
 * show a saved score from those images; downloading the song again fills them in.
 */
function lacksScoreImages(song: SongManifestItem, entry: OfflineEntry) {
  const expected = song.score.imageUrls?.length ?? 0;
  return expected > 0 && (entry.files.scoreImagePaths?.length ?? 0) !== expected;
}

export function hasSongUpdate(song: SongManifestItem, entry: OfflineEntry) {
  return (
    hasNewerTimestamp(song, entry) ||
    differsByHash(song, entry) ||
    differsBySize(song, entry) ||
    lacksScoreImages(song, entry)
  );
}

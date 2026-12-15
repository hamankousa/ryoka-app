import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";

import { SongManifestItem } from "../../domain/manifest";
import { downloadService, SongDownloadMeta } from "../download/downloadService";
import { getSongDownloadState } from "../download/downloadState";
import { OfflineEntry } from "../offline/offlineRepo";
import { audioEngine } from "../player/audioEngine";
import * as globalPlayer from "../player/globalPlayer";
import type { SongDownloadMark } from "../../ui/songs/SongRow";

export type SongDownloadState = ReturnType<typeof getSongDownloadState>;

function readCurrentSongId() {
  const getter = (globalPlayer as Partial<typeof globalPlayer>).getGlobalPlayerState;
  return typeof getter === "function" ? getter()?.currentSong?.id ?? null : null;
}

/**
 * Shared per-song state for song lists: offline/download status and what is playing.
 * Keeps every list screen in sync without each one re-implementing the subscriptions.
 */
export function useSongLibraryState() {
  const [offlineEntries, setOfflineEntries] = useState<Record<string, OfflineEntry>>({});
  const [downloadMetas, setDownloadMetas] = useState<Record<string, SongDownloadMeta>>({});
  const [downloadSnapshot, setDownloadSnapshot] = useState(downloadService.getSnapshot());
  const [currentSongId, setCurrentSongId] = useState<string | null>(readCurrentSongId());
  const [isPlaying, setIsPlaying] = useState(Boolean(audioEngine.getSnapshot()?.isPlaying));

  const refresh = useCallback(async () => {
    const [offline, metas] = await Promise.all([
      downloadService.listOfflineEntries(),
      downloadService.listDownloadMetas(),
    ]);
    setOfflineEntries(Object.fromEntries(offline.map((entry) => [entry.songId, entry])));
    setDownloadMetas(Object.fromEntries(metas.map((meta) => [meta.songId, meta])));
  }, []);

  useEffect(() => {
    let mounted = true;
    void refresh().catch(() => {});
    const unsubscribeDownload = downloadService.subscribe((snapshot) => {
      if (!mounted) {
        return;
      }
      setDownloadSnapshot(snapshot);
      void refresh().catch(() => {});
    });
    const unsubscribeAudio = audioEngine.subscribe((snapshot) => {
      setIsPlaying(Boolean(snapshot?.isPlaying));
    });
    const subscribe = (globalPlayer as Partial<typeof globalPlayer>).subscribeGlobalPlayer;
    const unsubscribePlayer =
      typeof subscribe === "function"
        ? subscribe((snapshot) => setCurrentSongId(snapshot.currentSong?.id ?? null))
        : () => {};
    return () => {
      mounted = false;
      unsubscribeDownload();
      unsubscribeAudio();
      unsubscribePlayer();
    };
  }, [refresh]);

  const getDownloadState = useCallback(
    (song: SongManifestItem): SongDownloadState =>
      getSongDownloadState(
        song,
        offlineEntries[song.id] ?? null,
        downloadService.getJobBySongId(downloadSnapshot, song.id),
        downloadMetas[song.id] ?? null
      ),
    [downloadMetas, downloadSnapshot, offlineEntries]
  );

  const getDownloadMark = useCallback(
    (song: SongManifestItem): SongDownloadMark => {
      if (Platform.OS === "web") {
        return null;
      }
      const state = getDownloadState(song);
      if (state.canCancel) {
        return "downloading";
      }
      if (state.canRetry) {
        return "failed";
      }
      if (state.badge === "更新あり") {
        return "update";
      }
      if (state.badge === "済") {
        return "downloaded";
      }
      return null;
    },
    [getDownloadState]
  );

  return {
    offlineEntries,
    downloadMetas,
    downloadSnapshot,
    refresh,
    getDownloadState,
    getDownloadMark,
    currentSongId,
    isPlaying,
  };
}

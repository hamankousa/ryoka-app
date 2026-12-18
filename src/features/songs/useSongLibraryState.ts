import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { SongManifestItem } from "../../domain/manifest";
import { downloadService, ServiceDownloadSnapshot, SongDownloadMeta } from "../download/downloadService";
import { downloadStatusKey, getSongDownloadState } from "../download/downloadState";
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
 * Records keyed by song id, without the usual inherited keys: a song id such as "constructor"
 * must find nothing, not a function.
 */
function byId<T>(items: T[], idOf: (item: T) => string): Record<string, T> {
  const record = Object.create(null) as Record<string, T>;
  for (const item of items) {
    record[idOf(item)] = item;
  }
  return record;
}

type SavedState = {
  offlineEntries: Record<string, OfflineEntry>;
  downloadMetas: Record<string, SongDownloadMeta>;
  /** Changes only with a job's status or the saved songs, not with progress. */
  downloadSnapshot: ServiceDownloadSnapshot;
  /** Every notice, progress included (for the screens that show a percentage). */
  progressSnapshot: ServiceDownloadSnapshot;
};

/**
 * One store for every screen. Each list screen (home, list, search, library, …) used to
 * subscribe on its own and re-read the saved songs from storage on every download notice;
 * while downloading that kept the app's JS thread fully busy. Now the store reads once per
 * change of status and the screens share the result.
 */
let saved: SavedState = {
  offlineEntries: byId<OfflineEntry>([], (entry) => entry.songId),
  downloadMetas: byId<SongDownloadMeta>([], (meta) => meta.songId),
  downloadSnapshot: downloadService.getSnapshot(),
  progressSnapshot: downloadService.getSnapshot(),
};
const statusListeners = new Set<() => void>();
const progressListeners = new Set<() => void>();
let stopListening: (() => void) | null = null;
let hiddenUsers = 0;
let lastKey: string | null = null;
let reading = false;
let readAgain = false;

function tell(listeners: Set<() => void>) {
  listeners.forEach((listener) => listener());
}

/**
 * Screens hear about status changes at most this often. During a bulk download a song
 * finishes every second or so, and each change redrew every list screen; gathering them
 * keeps the app responsive. The last change is always told.
 */
const STATUS_TELL_MS = 700;
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let lastStatusTellAt = 0;

function tellStatusSoon() {
  if (statusTimer) {
    return;
  }
  const wait = Math.max(0, lastStatusTellAt + STATUS_TELL_MS - Date.now());
  statusTimer = setTimeout(() => {
    statusTimer = null;
    lastStatusTellAt = Date.now();
    tell(statusListeners);
  }, wait);
}

/** The savedRevision the saved songs were last read at; null: never read. */
let entriesReadAt: number | null = null;
let entriesWanted = true;

async function readSaved({ entries = true }: { entries?: boolean } = {}) {
  entriesWanted = entriesWanted || entries;
  if (reading) {
    readAgain = true;
    return;
  }
  reading = true;
  try {
    do {
      readAgain = false;
      // The saved songs live in storage and only change with savedRevision; the download
      // history is in memory and cheap, so it is read on every change of status.
      const readEntries = entriesWanted;
      entriesWanted = false;
      const revision = saved.downloadSnapshot.savedRevision ?? 0;
      const [offline, metas] = await Promise.all([
        readEntries ? downloadService.listOfflineEntries() : null,
        downloadService.listDownloadMetas(),
      ]);
      if (offline) {
        entriesReadAt = revision;
      }
      saved = {
        ...saved,
        offlineEntries: offline ? byId(offline, (entry) => entry.songId) : saved.offlineEntries,
        downloadMetas: byId(metas, (meta) => meta.songId),
      };
      tellStatusSoon();
      tell(progressListeners);
    } while (readAgain);
  } finally {
    reading = false;
  }
}

function onDownloadNotice(snapshot: ServiceDownloadSnapshot) {
  const key = downloadStatusKey(snapshot);
  if (key === lastKey) {
    saved = { ...saved, progressSnapshot: snapshot };
    tell(progressListeners);
    return;
  }
  lastKey = key;
  saved = { ...saved, downloadSnapshot: snapshot, progressSnapshot: snapshot };
  tellStatusSoon();
  tell(progressListeners);
  void readSaved({ entries: entriesReadAt !== (snapshot.savedRevision ?? 0) }).catch(() => {});
}

function startListening() {
  if (!stopListening) {
    lastKey = null;
    stopListening = downloadService.subscribe(onDownloadNotice);
  }
}

function stopIfUnused() {
  if (stopListening && statusListeners.size === 0 && progressListeners.size === 0 && hiddenUsers === 0) {
    stopListening();
    stopListening = null;
  }
}

function subscribeStatus(listener: () => void) {
  statusListeners.add(listener);
  startListening();
  return () => {
    statusListeners.delete(listener);
    stopIfUnused();
  };
}

function subscribeProgress(listener: () => void) {
  progressListeners.add(listener);
  startListening();
  return () => {
    progressListeners.delete(listener);
    stopIfUnused();
  };
}

const getSaved = () => saved;
const neverSubscribe = () => () => {};
/** A hidden screen keeps the store listening (so it stays current) without being told. */
function subscribeHidden() {
  startListening();
  hiddenUsers += 1;
  return () => {
    hiddenUsers -= 1;
    stopIfUnused();
  };
}

/**
 * Shared per-song state for song lists: offline/download status and what is playing.
 * Keeps every list screen in sync without each one re-implementing the subscriptions.
 * `withProgress`: also re-render on every progress step (only for screens that show a %).
 * `active: false` (a hidden tab): no redraws at all until it is on view again, when it
 * reads the latest state.
 */
export function useSongLibraryState({
  withProgress = false,
  active = true,
}: { withProgress?: boolean; active?: boolean } = {}) {
  const state = useSyncExternalStore(active ? subscribeStatus : subscribeHidden, getSaved, getSaved);
  // subscribing to progress too re-renders on each step; the value read is the same store
  useSyncExternalStore(withProgress && active ? subscribeProgress : neverSubscribe, getSaved, getSaved);
  const { offlineEntries, downloadMetas } = state;
  const downloadSnapshot = withProgress ? state.progressSnapshot : state.downloadSnapshot;
  const [currentSongId, setCurrentSongId] = useState<string | null>(readCurrentSongId());
  const [isPlaying, setIsPlaying] = useState(Boolean(audioEngine.getSnapshot()?.isPlaying));

  const refresh = useCallback(() => readSaved(), []);

  useEffect(() => {
    // read what is saved when a screen opens (reads already running are joined, not repeated)
    void readSaved().catch(() => {});
    const unsubscribeAudio = audioEngine.subscribe((snapshot) => {
      setIsPlaying(Boolean(snapshot?.isPlaying));
    });
    const subscribe = (globalPlayer as Partial<typeof globalPlayer>).subscribeGlobalPlayer;
    const unsubscribePlayer =
      typeof subscribe === "function"
        ? subscribe((snapshot) => setCurrentSongId(snapshot.currentSong?.id ?? null))
        : () => {};
    return () => {
      unsubscribeAudio();
      unsubscribePlayer();
    };
  }, []);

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

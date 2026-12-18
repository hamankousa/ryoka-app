import { getAvailableAudioSources, SongManifestItem } from "../../domain/manifest";
import { Platform } from "react-native";
import { downloadService } from "../download/downloadService";
import { audioEngine } from "./audioEngine";
import {
  AudioSource,
  createPlayerStore,
  getPlayableAudioCandidates,
  NO_AUDIO_MESSAGE,
  resolveAudioSource,
} from "./playerStore";

export type LoopMode = "off" | "playlist" | "track";

type GlobalPlayerState = {
  currentSong: SongManifestItem | null;
  source: AudioSource;
  sourceLabel: string;
  loopMode: LoopMode;
  shuffleEnabled: boolean;
  /** The songs the player is working through, and where it is in them. */
  queue: SongManifestItem[];
  queueIndex: number;
};

const playerStore = createPlayerStore();
/**
 * The source the listener chose. A song without it plays the other one, and the next song
 * that has it goes back to it (the store holds the source actually playing).
 */
let preferredSource: AudioSource = "vocal";
const PREV_RESTART_THRESHOLD_SEC = 5;
/** Stopped this close to the end counts as "the song is over". */
const AT_END_TOLERANCE_SEC = 0.5;
let state: GlobalPlayerState = {
  currentSong: null,
  source: "vocal",
  sourceLabel: "Vocal",
  loopMode: "off",
  shuffleEnabled: false,
  queue: [],
  queueIndex: -1,
};
const listeners = new Set<(snapshot: GlobalPlayerState) => void>();
let lastAudioSnapshot = audioEngine.getSnapshot();

function emit() {
  for (const listener of listeners) {
    listener(state);
  }
}

/**
 * Play again from where it stopped. When the song has played to its end, start it over:
 * the player stays at the last moment, and "continue" from there would make no sound.
 */
async function resumePlayback() {
  const snap = audioEngine.getSnapshot();
  if (snap.durationSec > 0 && snap.positionSec >= snap.durationSec - AT_END_TOLERANCE_SEC) {
    await audioEngine.seek(0);
  }
  await audioEngine.resume();
}

function syncAudioLoopFlag() {
  void audioEngine.setLoopEnabled(state.loopMode === "track");
}

function syncStateFromStore() {
  const store = playerStore.getState();
  state = {
    ...state,
    currentSong: store.currentSong ?? null,
    source: store.source,
    sourceLabel: store.source === "piano" ? "Piano" : "Vocal",
    queue: store.queue,
    queueIndex: store.currentIndex,
  };
  emit();
}

async function playCurrentFromStore(toggleIfSame: boolean) {
  const store = playerStore.getState();
  if (!store.currentSong) {
    return;
  }

  // A song without the chosen source plays the one it has (and the player shows that one).
  const source = resolveAudioSource(store.currentSong, preferredSource);
  if (!source) {
    throw new Error(NO_AUDIO_MESSAGE);
  }
  if (source !== store.source) {
    playerStore.setSource(source);
  }

  // only saved files that are really there; a missing one is streamed instead
  const offlineFiles = await downloadService.getUsableOfflineFiles(store.currentSong.id);
  const candidates = getPlayableAudioCandidates(
    store.currentSong,
    offlineFiles
      ? {
          songId: store.currentSong.id,
          vocalPath: offlineFiles.vocalAudioPath,
          pianoPath: offlineFiles.pianoAudioPath,
        }
      : undefined,
    source,
    {
      platformOs: Platform.OS,
    }
  );
  const primaryUri = candidates[0];
  const snap = audioEngine.getSnapshot();

  // After a failed load, play means "try again", not resume the broken player.
  if (toggleIfSame && snap.uri === primaryUri && !snap.error) {
    if (snap.isPlaying) {
      await audioEngine.pause();
    } else {
      await resumePlayback();
    }
    syncStateFromStore();
    return;
  }

  let lastError: unknown;
  for (const uri of candidates) {
    try {
      await audioEngine.play(uri, {
        title: store.currentSong.title,
        artist: store.currentSong.yearLabel ?? (source === "piano" ? "ピアノ" : "歌"),
      });
      syncStateFromStore();
      return;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("playback failed");
}

/**
 * What plays when a song ends, as in Spotify: the next song of the list, also with repeat off.
 * Repeat off stops after the last song; repeat all starts the list again; repeat one never
 * gets here (the song itself loops).
 */
async function handleTrackFinished() {
  if (state.loopMode === "track") {
    return;
  }
  const store = playerStore.getState();
  if (!store.currentSong || store.queue.length === 0) {
    return;
  }
  const isLast = store.currentIndex >= store.queue.length - 1;
  if (state.shuffleEnabled && store.queue.length > 1) {
    const currentIndex = store.currentIndex;
    let randomIndex = currentIndex;
    while (randomIndex === currentIndex) {
      randomIndex = Math.floor(Math.random() * store.queue.length);
    }
    playerStore.setQueue(store.queue, randomIndex);
    playerStore.setSource(store.source);
  } else if (!isLast) {
    playerStore.next();
  } else if (state.loopMode === "playlist") {
    playerStore.setQueue(store.queue, 0);
    playerStore.setSource(store.source);
  } else {
    return;
  }
  await playCurrentFromStore(false);
}

audioEngine.subscribe((snapshot) => {
  const didFinishCurrentTrack =
    lastAudioSnapshot.isPlaying &&
    !snapshot.isPlaying &&
    snapshot.durationSec > 0 &&
    snapshot.positionSec >= snapshot.durationSec - 0.05 &&
    snapshot.uri &&
    snapshot.uri === lastAudioSnapshot.uri;

  lastAudioSnapshot = snapshot;

  if (didFinishCurrentTrack) {
    void handleTrackFinished();
  }
});

export function getGlobalPlayerState() {
  return state;
}

export function subscribeGlobalPlayer(listener: (snapshot: GlobalPlayerState) => void) {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export function cycleLoopModeGlobal() {
  state = {
    ...state,
    loopMode:
      state.loopMode === "off" ? "playlist" : state.loopMode === "playlist" ? "track" : "off",
  };
  syncAudioLoopFlag();
  emit();
}

export async function playSongWithQueue(
  songs: SongManifestItem[],
  song: SongManifestItem,
  source: AudioSource,
  toggleIfSame = true
) {
  if (getAvailableAudioSources(song).length === 0) {
    throw new Error(NO_AUDIO_MESSAGE);
  }
  // Songs without any recording are left out of the queue, so "next" never stops on one.
  const playable = songs.filter((item) => getAvailableAudioSources(item).length > 0);
  const index = playable.findIndex((item) => item.id === song.id);
  if (index < 0) {
    return;
  }
  playerStore.setQueue(playable, index);
  playerStore.setSource(source);
  preferredSource = source;
  await playCurrentFromStore(toggleIfSame);
}

export async function playPauseGlobal() {
  const snap = audioEngine.getSnapshot();
  if (snap.isPlaying) {
    await audioEngine.pause();
    return;
  }
  // After a failed load (e.g. offline), play means "load it again", not resume the broken player.
  if (snap.uri && !snap.error) {
    await resumePlayback();
    return;
  }
  await playCurrentFromStore(false);
}

export async function prevGlobal() {
  const snapshot = audioEngine.getSnapshot();
  if (snapshot.positionSec >= PREV_RESTART_THRESHOLD_SEC) {
    await audioEngine.seek(0);
    return;
  }
  playerStore.prev();
  await playCurrentFromStore(false);
}

export async function nextGlobal() {
  const store = playerStore.getState();
  if (state.shuffleEnabled && store.queue.length > 1) {
    const currentIndex = store.currentIndex;
    let randomIndex = currentIndex;
    while (randomIndex === currentIndex) {
      randomIndex = Math.floor(Math.random() * store.queue.length);
    }
    playerStore.setQueue(store.queue, randomIndex);
    playerStore.setSource(store.source);
    await playCurrentFromStore(false);
    return;
  }
  playerStore.next();
  await playCurrentFromStore(false);
}

export async function selectSourceGlobal(source: AudioSource) {
  playerStore.setSource(source);
  preferredSource = source;
  await playCurrentFromStore(false);
}

export function toggleShuffleGlobal() {
  state = {
    ...state,
    shuffleEnabled: !state.shuffleEnabled,
  };
  emit();
}

/** Jump to a song already in the queue ("次に再生" list), keeping the queue as it is. */
export async function playQueueIndexGlobal(index: number) {
  const store = playerStore.getState();
  if (index < 0 || index >= store.queue.length) {
    return;
  }
  playerStore.setQueue(store.queue, index);
  playerStore.setSource(store.source);
  await playCurrentFromStore(false);
}

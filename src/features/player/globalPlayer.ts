import { getAvailableAudioSources, hasAudioSource, SongManifestItem } from "../../domain/manifest";
import { songYear } from "../../domain/songPeriod";
import { Platform } from "react-native";
import { downloadService } from "../download/downloadService";
import { audioEngine } from "./audioEngine";
import { isMidiUrl } from "./audioSource";
import { NATIVE_MIDI_UNSUPPORTED_MESSAGE } from "./nativeMidiEngine";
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
  /** Something the listener should know about what plays (e.g. the sung track instead of the piano). */
  notice?: string;
};

export const PIANO_UNAVAILABLE_NOTICE = "この端末ではピアノを再生できないため、歌を流しています。";
export const PIANO_FAILED_NOTICE = "ピアノを再生できなかったため、歌を流しています。";
export const TRANSCRIBED_UNAVAILABLE_NOTICE = "この端末では耳コピを再生できないため、歌を流しています。";
export const TRANSCRIBED_FAILED_NOTICE = "耳コピを再生できなかったため、歌を流しています。";

/** The name of each source as the player state carries it (the player screen reads it). */
const SOURCE_LABELS: Record<AudioSource, string> = { vocal: "Vocal", piano: "Piano", transcribed: "Transcribed" };
/** Shown as the artist in the phone's own player when the song has no year. */
const SOURCE_NAMES: Record<AudioSource, string> = { vocal: "歌", piano: "ピアノ", transcribed: "耳コピ" };
/** A song with only the piano part, chosen on a phone that cannot play the piano. */
export const PIANO_ONLY_UNPLAYABLE_MESSAGE = "この曲はピアノの音源しかなく、この端末ではピアノを再生できないため再生できません。";

/** A song with only the transcribed melody, chosen on a phone that cannot play MIDI. */
export const TRANSCRIBED_ONLY_UNPLAYABLE_MESSAGE =
  "この曲は耳コピの音源しかなく、この端末では耳コピを再生できないため再生できません。";

/**
 * Whether this device can play something of the song: its sung track, or one of its MIDI
 * sources (the piano part, the transcribed melody) where MIDI plays. A song with only MIDI
 * sources does not play on iPhone and in Expo Go.
 */
export function canPlayOnThisDevice(song: SongManifestItem) {
  if (hasAudioSource(song, "vocal")) {
    return true;
  }
  const piano = song.audio.pianoMp3Url;
  if (piano && !isMidiUrl(piano)) {
    return true;
  }
  return (Boolean(piano) || hasAudioSource(song, "transcribed")) && audioEngine.canPlayMidi();
}

/** Why a song with sources cannot be played here (see canPlayOnThisDevice). */
function unplayableMessage(song: SongManifestItem) {
  return song.audio.pianoMp3Url ? PIANO_ONLY_UNPLAYABLE_MESSAGE : TRANSCRIBED_ONLY_UNPLAYABLE_MESSAGE;
}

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
/** Every request to play gets a number; one overtaken by a newer request stops where it is. */
let playGeneration = 0;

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
    sourceLabel: SOURCE_LABELS[store.source],
    queue: store.queue,
    queueIndex: store.currentIndex,
  };
  emit();
}

async function playCurrentFromStore(toggleIfSame: boolean) {
  const generation = ++playGeneration;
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
  if (generation !== playGeneration) {
    // 歌⇔ピアノ or another song was chosen meanwhile: only the last choice plays
    return;
  }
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
  for (const [index, uri] of candidates.entries()) {
    try {
      // only the first candidate is the MIDI file (piano part or transcribed melody); the next
      // one is the sung track instead of it
      const playsMidi = source !== "vocal" && index === 0;
      await audioEngine.play(uri, {
        title: store.currentSong.title,
        artist: store.currentSong.yearLabel ?? SOURCE_NAMES[playsMidi ? source : "vocal"],
        year: songYear(store.currentSong.id) ?? undefined,
      });
      if (generation !== playGeneration) {
        return;
      }
      let notice: string | undefined;
      if (index > 0 && source !== "vocal") {
        // The MIDI file could not play (no MIDI player on iPhone and in Expo Go) and the sung
        // track plays instead: show that, rather than "ピアノ" or "耳コピ" over the singing.
        playerStore.setSource("vocal");
        const unsupported = lastError instanceof Error && lastError.message === NATIVE_MIDI_UNSUPPORTED_MESSAGE;
        if (unsupported) {
          // this phone cannot play MIDI at all: the next songs are chosen as sung ones
          preferredSource = "vocal";
        }
        if (source === "transcribed") {
          notice = unsupported ? TRANSCRIBED_UNAVAILABLE_NOTICE : TRANSCRIBED_FAILED_NOTICE;
        } else {
          notice = unsupported ? PIANO_UNAVAILABLE_NOTICE : PIANO_FAILED_NOTICE;
        }
      }
      state = { ...state, notice };
      syncStateFromStore();
      return;
    } catch (error) {
      if (generation !== playGeneration) {
        return;
      }
      lastError = error;
    }
  }

  // The player shows the song that could not play (with the engine's error), not the one before.
  state = { ...state, notice: undefined };
  syncStateFromStore();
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
    // nobody waits for this: a next song that cannot play shows its error in the player
    void handleTrackFinished().catch(() => undefined);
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
  if (!canPlayOnThisDevice(song)) {
    throw new Error(unplayableMessage(song));
  }
  // Songs this device cannot play (no recording, or only a piano part where the piano does not
  // play) are left out of the queue, so "next" and the end of a song never stop on one.
  const playable = songs.filter(canPlayOnThisDevice);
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
  if (store.queue.length > 0 && store.currentIndex >= store.queue.length - 1) {
    if (state.loopMode === "playlist") {
      // repeat all: past the last song comes the first one again
      playerStore.setQueue(store.queue, 0);
      playerStore.setSource(store.source);
      await playCurrentFromStore(false);
      return;
    }
    // Nothing comes after the last song: stop there (as at its natural end), instead of
    // starting the same song over.
    const snap = audioEngine.getSnapshot();
    if (snap.isPlaying) {
      await audioEngine.pause();
    }
    if (snap.durationSec > 0) {
      await audioEngine.seek(snap.durationSec);
    }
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

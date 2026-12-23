import { AudioSourceKind, getAudioSourceUrl, hasAudioSource, SongManifestItem } from "../../domain/manifest";
import { isMidiUrl } from "./audioSource";

/** 歌 (vocal), ピアノ (piano: the score as MIDI) or 耳コピ (transcribed: the melody written down from the vocal). */
export type AudioSource = AudioSourceKind;

/**
 * What to play instead when the song does not have the source asked for, in order. The
 * transcribed melody is uncertain, so it only stands in when the song has nothing else.
 */
const FALLBACK_SOURCES: Record<AudioSource, AudioSource[]> = {
  vocal: ["piano", "transcribed"],
  piano: ["vocal", "transcribed"],
  transcribed: ["piano", "vocal"],
};

/** Shown when a song has neither a vocal recording nor a piano part. */
export const NO_AUDIO_MESSAGE = "この曲には音源（歌・ピアノ）がありません。";

export type OfflineAudioEntry = {
  songId: string;
  vocalPath?: string;
  pianoPath?: string;
};

export type PlayerState = {
  queue: SongManifestItem[];
  currentIndex: number;
  currentSong?: SongManifestItem;
  isPlaying: boolean;
  positionSec: number;
  source: AudioSource;
};

export type PlayableAudioUrlOptions = {
  platformOs?: string;
};

/**
 * The source to play: the one asked for when the song has it, else the next best one it has
 * (see FALLBACK_SOURCES), else null (the song has no recording at all).
 */
export function resolveAudioSource(song: SongManifestItem, requested: AudioSource): AudioSource | null {
  if (hasAudioSource(song, requested)) {
    return requested;
  }
  return FALLBACK_SOURCES[requested].find((source) => hasAudioSource(song, source)) ?? null;
}

/**
 * Where to play this source from: the saved copy when there is one, else online. Undefined when
 * the song has no such source (a saved file of a part the list no longer has is not used).
 * The transcribed melody is not among the saved files: it always plays from the content host.
 */
export function getPreferredAudioUrl(
  song: SongManifestItem,
  offline?: OfflineAudioEntry,
  source: AudioSource = song.audio.defaultSource
): string | undefined {
  if (!hasAudioSource(song, source)) {
    return undefined;
  }
  if (offline && offline.songId === song.id) {
    if (source === "vocal" && offline.vocalPath) {
      return offline.vocalPath;
    }
    if (source === "piano" && offline.pianoPath) {
      return offline.pianoPath;
    }
  }

  return getAudioSourceUrl(song, source);
}

export function getPlayableAudioUrl(
  song: SongManifestItem,
  offline?: OfflineAudioEntry,
  source: AudioSource = song.audio.defaultSource,
  options?: PlayableAudioUrlOptions
): string | undefined {
  return getPlayableAudioCandidates(song, offline, source, options)[0];
}

/**
 * The URLs to try in order for this source. Empty when the song does not have it: pick another
 * source first (resolveAudioSource). On phones a MIDI file (the piano part, or the transcribed
 * melody) that fails falls back to the vocal recording, when the song has one.
 */
export function getPlayableAudioCandidates(
  song: SongManifestItem,
  offline?: OfflineAudioEntry,
  source: AudioSource = song.audio.defaultSource,
  options?: PlayableAudioUrlOptions
): string[] {
  const preferred = getPreferredAudioUrl(song, offline, source);
  if (!preferred) {
    return [];
  }
  if (source === "vocal" || !isMidiUrl(preferred)) {
    return [preferred];
  }

  const platformOs = options?.platformOs;
  if (!platformOs || platformOs === "web") {
    return [preferred];
  }

  const fallbackVocal = getPreferredAudioUrl(song, offline, "vocal");
  if (!fallbackVocal || fallbackVocal === preferred) {
    return [preferred];
  }

  return [preferred, fallbackVocal];
}

export function createPlayerStore(initialSource: AudioSource = "vocal") {
  let state: PlayerState = {
    queue: [],
    currentIndex: -1,
    currentSong: undefined,
    isPlaying: false,
    positionSec: 0,
    source: initialSource,
  };

  const syncSong = () => {
    state = {
      ...state,
      currentSong: state.currentIndex >= 0 ? state.queue[state.currentIndex] : undefined,
    };
  };

  return {
    getState: () => state,
    setQueue: (songs: SongManifestItem[], startIndex = 0) => {
      const safeIndex = songs.length === 0 ? -1 : Math.min(Math.max(startIndex, 0), songs.length - 1);
      state = {
        ...state,
        queue: songs,
        currentIndex: safeIndex,
        positionSec: 0,
        isPlaying: false,
      };
      syncSong();
    },
    play: () => {
      if (!state.currentSong && state.queue.length > 0) {
        state = { ...state, currentIndex: 0 };
        syncSong();
      }
      state = { ...state, isPlaying: Boolean(state.currentSong) };
    },
    pause: () => {
      state = { ...state, isPlaying: false };
    },
    seek: (positionSec: number) => {
      state = { ...state, positionSec: Math.max(positionSec, 0) };
    },
    next: () => {
      if (state.currentIndex < state.queue.length - 1) {
        state = { ...state, currentIndex: state.currentIndex + 1, positionSec: 0 };
        syncSong();
      }
    },
    prev: () => {
      if (state.currentIndex > 0) {
        state = { ...state, currentIndex: state.currentIndex - 1, positionSec: 0 };
        syncSong();
      }
    },
    setSource: (source: AudioSource) => {
      state = { ...state, source };
    },
  };
}

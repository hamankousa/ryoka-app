import Constants from "expo-constants";
import { Platform } from "react-native";

import RyokaMidi, { RyokaMidiNativeModule, RyokaMidiStatus } from "../../../modules/ryoka-midi";
import { MIDI_GUIDE_MAX_FPS, PLAYER_POSITION_PUBLISH_FPS, shouldAdvanceFrame } from "../../domain/frameSync";
import { DEFAULT_DRUM_MODE, DrumMode, hasPercussion } from "../../domain/midiPercussion";
import { ChordVoice, DEFAULT_CHORD_VOICE } from "../../domain/chordVoice";
import { MidiHarmony } from "../../domain/midiHarmony";
import { MidiPitchGuideNote, toPitchGuideNotes } from "../../domain/midiPitchGuide";
import { buildMidiSchedule } from "./midiParser";
import { base64ToBytes, bytesToBase64, renderMidiForPlayback } from "./midiRender";
import { MAX_MIDI_FILE_BYTES, MIDI_TOO_LARGE_MESSAGE, MidiFileError, assertMidiResponseSize } from "./midiSafety";
import { clampTempoRate, clampPosition } from "./midiTransport";
import { DEFAULT_NATIVE_MIDI_TIMBRE, NATIVE_CHORD_PROGRAMS, NATIVE_MIDI_VOICES } from "./nativeMidiVoices";
import { MAX_OCTAVE_SHIFT, MIN_OCTAVE_SHIFT, MidiTimbre } from "./webMidiEngine";

/** Expo Go and iPhone have no piano player (modules/ryoka-midi is Android only). */
export const NATIVE_MIDI_UNSUPPORTED_MESSAGE = "この端末ではピアノを再生できません。歌を選んでください。";

/** How far the estimated position may drift from the player's before it is corrected. */
const POSITION_DRIFT_TOLERANCE_SEC = 0.12;
const TICK_INTERVAL_MS = 8;
/** Ask the player for its real position every this many ticks (about 5 times a second). */
const STATUS_SYNC_EVERY_TICKS = 25;
/** Right after a load or a seek the player may still report the old position for a moment. */
const POSITION_SETTLE_MS = 400;
/** A song that stops by itself this close to its end has finished (see applyStatus). */
const END_OF_SONG_TOLERANCE_MS = 300;

import type { NowPlayingInfo } from "./nowPlayingInfo";

export type NativeMidiBridge = Pick<
  RyokaMidiNativeModule,
  "load" | "pause" | "resume" | "stop" | "seek" | "setLoop" | "getStatus"
> &
  Partial<Pick<RyokaMidiNativeModule, "addListener" | "setNowPlaying" | "unload">>;

export type NativeMidiSnapshot = {
  isPlaying: boolean;
  uri?: string;
  error?: string;
  /** Position and length in "score seconds": the song's own time at normal tempo. */
  positionSec: number;
  durationSec: number;
  midiNotes?: MidiPitchGuideNote[];
  midiHarmony?: MidiHarmony;
  tempoRate: number;
  timbre: MidiTimbre;
  octaveShift: number;
  loopEnabled: boolean;
  drumMode: DrumMode;
  hasDrums: boolean;
  /** The estimated chords sound under the melody. */
  chordsEnabled: boolean;
  /** What they are played with. */
  chordVoice: ChordVoice;
};

function getNativeBridge(): NativeMidiBridge | null {
  const module = RyokaMidi as NativeMidiBridge | null;
  if (!module?.load || !module.pause || !module.resume || !module.stop || !module.seek) {
    return null;
  }
  return module;
}

function isExpoGoRuntime() {
  const executionEnvironment = (Constants as { executionEnvironment?: string }).executionEnvironment;
  return executionEnvironment === "storeClient";
}

function clampOctaveShift(shift: number) {
  const rounded = Math.round(shift);
  return Math.min(MAX_OCTAVE_SHIFT, Math.max(MIN_OCTAVE_SHIFT, rounded));
}

/** Reads a song's MIDI file from the network, or from the device when it was downloaded. */
async function readMidiBytes(uri: string): Promise<Uint8Array> {
  if (/^https?:\/\//i.test(uri)) {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    assertMidiResponseSize(response);
    return new Uint8Array(await response.arrayBuffer());
  }
  const fileSystem = require("expo-file-system/legacy") as {
    readAsStringAsync: (fileUri: string, options: { encoding: "base64" }) => Promise<string>;
    getInfoAsync?: (fileUri: string) => Promise<{ exists: boolean; size?: number }>;
  };
  const info = await fileSystem.getInfoAsync?.(uri).catch(() => null);
  if (info?.exists && typeof info.size === "number" && info.size > MAX_MIDI_FILE_BYTES) {
    // not read into memory at all (as text it would take even more room)
    throw new MidiFileError(MIDI_TOO_LARGE_MESSAGE);
  }
  return base64ToBytes(await fileSystem.readAsStringAsync(uri, { encoding: "base64" }));
}

export function createNativeMidiEngine({
  bridge = getNativeBridge(),
  readBytes = readMidiBytes,
  nowMs = () => Date.now(),
}: {
  bridge?: NativeMidiBridge | null;
  readBytes?: (uri: string) => Promise<Uint8Array>;
  nowMs?: () => number;
} = {}) {
  let snapshot: NativeMidiSnapshot = {
    isPlaying: false,
    positionSec: 0,
    durationSec: 0,
    midiNotes: undefined,
    midiHarmony: undefined,
    tempoRate: 1,
    timbre: DEFAULT_NATIVE_MIDI_TIMBRE,
    octaveShift: 0,
    loopEnabled: false,
    drumMode: DEFAULT_DRUM_MODE,
    hasDrums: false,
    chordsEnabled: false,
    chordVoice: DEFAULT_CHORD_VOICE,
  };
  const listeners = new Set<(next: NativeMidiSnapshot) => void>();
  const positionListeners = new Set<(positionSec: number) => void>();
  /** The song as downloaded; the player gets a re-rendered copy of it. */
  let source: { uri: string; bytes: Uint8Array; harmony: MidiHarmony } | null = null;
  let playRequestId = 0;
  /** Commands reach the player one at a time, in the order they were asked for. */
  let commandQueue: Promise<unknown> = Promise.resolve();
  /** While a (re)load is waiting or running, the player's reported position is stale. */
  let loadsInFlight = 0;
  let reloadWanted = false;
  /** While a pause or resume is on its way, a report from the player may describe the time before it. */
  let transportInFlight = 0;

  let tickerHandle: ReturnType<typeof setTimeout> | null = null;
  let tickerLastTimestampMs: number | null = null;
  let lastPublishedMs: number | null = null;
  let tickCount = 0;
  let clockStartMs = 0;
  let clockStartSec = 0;
  let positionSettledAtMs = 0;

  const emitPosition = () => {
    for (const listener of positionListeners) {
      listener(snapshot.positionSec);
    }
  };

  const emit = () => {
    lastPublishedMs = null;
    for (const listener of listeners) {
      listener(snapshot);
    }
    emitPosition();
  };

  const enqueue = <T>(command: () => Promise<T>): Promise<T> => {
    const run = commandQueue.then(command, command);
    commandQueue = run.catch(() => undefined);
    return run;
  };

  const toPlayerMs = (scoreSec: number) => (scoreSec / snapshot.tempoRate) * 1000;
  const toScoreSec = (playerMs: number) => (playerMs / 1000) * snapshot.tempoRate;
  const upperBound = () => snapshot.durationSec || Number.MAX_SAFE_INTEGER;

  const restartClock = (positionSec: number) => {
    clockStartMs = nowMs();
    clockStartSec = positionSec;
  };

  const estimatePositionSec = () => {
    if (!snapshot.isPlaying) {
      return snapshot.positionSec;
    }
    const elapsedSec = ((nowMs() - clockStartMs) / 1000) * snapshot.tempoRate;
    return clampPosition(clockStartSec + elapsedSec, upperBound());
  };

  const stopTicker = () => {
    if (tickerHandle) {
      clearTimeout(tickerHandle);
      tickerHandle = null;
    }
    tickerLastTimestampMs = null;
    lastPublishedMs = null;
    tickCount = 0;
  };

  /** Takes in what the player itself reports: ended, failed, paused by the system, real position. */
  const applyStatus = (status: RyokaMidiStatus) => {
    if (loadsInFlight > 0 || !source) {
      return;
    }
    if (transportInFlight > 0 && !status.error) {
      return;
    }
    if (status.error) {
      stopTicker();
      snapshot = { ...snapshot, isPlaying: false, error: status.error };
      emit();
      return;
    }
    // The player can say "stopped" a moment before it says "ended". Whoever listens for the end
    // of a song (to start the next one) needs both in the same update, so treat it as the end.
    const stoppedAtTheEnd =
      status.isLoaded &&
      snapshot.isPlaying &&
      !status.isPlaying &&
      !snapshot.loopEnabled &&
      status.durationMs > 0 &&
      status.positionMs >= status.durationMs - END_OF_SONG_TOLERANCE_MS &&
      nowMs() >= positionSettledAtMs;
    if (status.ended || stoppedAtTheEnd) {
      if (snapshot.isPlaying || snapshot.positionSec < snapshot.durationSec) {
        stopTicker();
        snapshot = { ...snapshot, isPlaying: false, positionSec: snapshot.durationSec };
        emit();
      }
      return;
    }
    if (!status.isLoaded) {
      return;
    }

    const playerSec = clampPosition(toScoreSec(status.positionMs), upperBound());
    if (status.isPlaying !== snapshot.isPlaying) {
      restartClock(playerSec);
      snapshot = { ...snapshot, isPlaying: status.isPlaying, positionSec: playerSec };
      emit();
      if (status.isPlaying) {
        startTicker();
      } else {
        stopTicker();
      }
      return;
    }
    if (nowMs() < positionSettledAtMs) {
      return;
    }
    if (Math.abs(playerSec - estimatePositionSec()) > POSITION_DRIFT_TOLERANCE_SEC) {
      restartClock(playerSec);
      snapshot = { ...snapshot, positionSec: playerSec };
      emit();
    }
  };

  function startTicker() {
    if (tickerHandle) {
      return;
    }

    const step = () => {
      tickerHandle = null;
      if (!snapshot.isPlaying) {
        tickerLastTimestampMs = null;
        return;
      }

      const now = nowMs();
      if (shouldAdvanceFrame(tickerLastTimestampMs, now, MIDI_GUIDE_MAX_FPS)) {
        // The end of the song is announced by the player (applyStatus), not guessed here.
        snapshot = { ...snapshot, positionSec: estimatePositionSec() };
        tickerLastTimestampMs = now;
        // the pitch guide follows every frame; the rest of the player only a few times a second
        if (shouldAdvanceFrame(lastPublishedMs, now, PLAYER_POSITION_PUBLISH_FPS)) {
          emit();
          lastPublishedMs = now;
        } else {
          emitPosition();
        }
      }

      tickCount += 1;
      if (bridge && tickCount % STATUS_SYNC_EVERY_TICKS === 0) {
        void bridge
          .getStatus()
          .then(applyStatus)
          .catch(() => {
            // ignore status sync errors
          });
      }

      tickerHandle = setTimeout(step, TICK_INTERVAL_MS);
    };

    tickerHandle = setTimeout(step, TICK_INTERVAL_MS);
  }

  /** Renders the song with the current settings and hands it to the player. */
  const loadIntoPlayer = async (positionSec: number, autoPlay: boolean) => {
    if (!bridge || !source) {
      return;
    }
    const { chordVoice } = snapshot;
    const chordNotes = chordVoice === "guitar" ? source.harmony.strummed : source.harmony.accompaniment;
    const rendered = renderMidiForPlayback(source.bytes, {
      tempoRate: snapshot.tempoRate,
      program: NATIVE_MIDI_VOICES[snapshot.timbre].program,
      octaveShift: snapshot.octaveShift,
      drumMode: snapshot.drumMode,
      accompaniment: snapshot.chordsEnabled ? chordNotes : undefined,
      accompanimentProgram: chordVoice === "melody" ? undefined : NATIVE_CHORD_PROGRAMS[chordVoice],
    });
    await bridge.load({
      midiBase64: bytesToBase64(rendered),
      positionMs: toPlayerMs(positionSec),
      loop: snapshot.loopEnabled,
      autoPlay,
    });
    restartClock(positionSec);
    positionSettledAtMs = nowMs() + POSITION_SETTLE_MS;
  };

  /** After tempo, instrument, octave or drums changed: reload at the same place in the song. */
  const reloadIfLoaded = async () => {
    if (!bridge || !source) {
      return;
    }
    reloadWanted = true;
    loadsInFlight += 1;
    try {
      await enqueue(async () => {
        if (!reloadWanted) {
          // an earlier queued reload already picked up this change
          return;
        }
        reloadWanted = false;
        await loadIntoPlayer(estimatePositionSec(), snapshot.isPlaying);
      });
    } catch (error) {
      stopTicker();
      snapshot = {
        ...snapshot,
        isPlaying: false,
        error: error instanceof Error ? error.message : "playback failed",
      };
      emit();
    } finally {
      loadsInFlight -= 1;
    }
  };

  const isSupported = () => {
    return Platform.OS !== "web" && !isExpoGoRuntime() && Boolean(bridge);
  };

  bridge?.addListener?.("onStatus", applyStatus);

  return {
    isSupported,
    getSnapshot: () => snapshot,
    subscribe(listener: (next: NativeMidiSnapshot) => void) {
      listeners.add(listener);
      listener(snapshot);
      return () => {
        listeners.delete(listener);
      };
    },
    /** The position at every frame (for the pitch guide); subscribe() hears it a few times a second. */
    subscribePosition(listener: (positionSec: number) => void) {
      positionListeners.add(listener);
      return () => {
        positionListeners.delete(listener);
      };
    },
    async play(uri: string, info?: NowPlayingInfo) {
      if (!isSupported() || !bridge) {
        throw new Error(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
      }
      const requestId = ++playRequestId;
      if (info && bridge.setNowPlaying) {
        // shown in the notification that keeps the piano playing in the background
        void enqueue(() => bridge.setNowPlaying!(info.title, info.artist ?? "")).catch(() => undefined);
      }
      if (snapshot.midiNotes && snapshot.uri !== uri) {
        // the notes on screen belong to the song before: gone at once, like its sound
        snapshot = { ...snapshot, midiNotes: undefined, midiHarmony: undefined };
        emit();
      }
      if (source && snapshot.isPlaying) {
        // the song that is playing stops right away; the new one starts once it has been read
        stopTicker();
        void enqueue(() => bridge.pause()).catch(() => undefined);
      }
      const bytes = source?.uri === uri ? source.bytes : await readBytes(uri);
      const schedule = buildMidiSchedule(bytes, info?.year);
      if (requestId !== playRequestId) {
        // another song was asked for while this one was downloading
        return;
      }
      const notes = toPitchGuideNotes(schedule.notes);

      source = { uri, bytes, harmony: schedule.harmony };
      reloadWanted = false;
      stopTicker();
      loadsInFlight += 1;
      try {
        await enqueue(() => loadIntoPlayer(0, true));
      } finally {
        loadsInFlight -= 1;
      }
      if (requestId !== playRequestId) {
        return;
      }

      restartClock(0);
      snapshot = {
        ...snapshot,
        isPlaying: true,
        uri,
        error: undefined,
        positionSec: 0,
        durationSec: schedule.durationSec,
        midiNotes: notes,
        midiHarmony: schedule.harmony,
        hasDrums: hasPercussion(schedule.notes),
      };
      emit();
      startTicker();
    },
    async pause() {
      if (!bridge) {
        return;
      }
      const positionSec = estimatePositionSec();
      stopTicker();
      snapshot = { ...snapshot, isPlaying: false, positionSec };
      emit();
      transportInFlight += 1;
      try {
        await enqueue(() => bridge.pause());
      } finally {
        transportInFlight -= 1;
      }
    },
    async resume() {
      if (!bridge || !source || snapshot.isPlaying) {
        return;
      }
      // after the song has ended, the player starts over from the top
      const positionSec =
        snapshot.durationSec > 0 && snapshot.positionSec >= snapshot.durationSec ? 0 : snapshot.positionSec;
      // Playing from this moment on, before the player has answered: a pause tapped right after
      // has to see "playing" and pause, not ask for a second resume (which left it playing).
      restartClock(positionSec);
      snapshot = { ...snapshot, isPlaying: true, positionSec };
      emit();
      startTicker();
      transportInFlight += 1;
      try {
        await enqueue(() => bridge.resume());
      } catch (error) {
        stopTicker();
        snapshot = {
          ...snapshot,
          isPlaying: false,
          error: error instanceof Error ? error.message : "playback failed",
        };
        emit();
      } finally {
        transportInFlight -= 1;
      }
    },
    async stop() {
      playRequestId += 1;
      stopTicker();
      snapshot = { ...snapshot, isPlaying: false, positionSec: 0 };
      emit();
      if (bridge) {
        await enqueue(() => bridge.stop());
      }
    },
    /**
     * Another kind of playback takes over: stop, and let the player free the song and the
     * synthesizer (stop() keeps them, to play the same song again).
     */
    async unload() {
      playRequestId += 1;
      reloadWanted = false;
      stopTicker();
      const hadSource = source !== null;
      source = null;
      snapshot = { ...snapshot, isPlaying: false, positionSec: 0 };
      emit();
      if (!bridge) {
        return;
      }
      if (bridge.unload) {
        await enqueue(() => bridge.unload!());
      } else if (hadSource) {
        await enqueue(() => bridge.stop());
      }
    },
    async seek(positionSec: number) {
      if (!Number.isFinite(positionSec)) {
        return;
      }
      const next = clampPosition(positionSec, upperBound());
      restartClock(next);
      snapshot = { ...snapshot, positionSec: next };
      emit();
      if (bridge) {
        await enqueue(async () => {
          await bridge.seek(toPlayerMs(next));
          restartClock(next);
          positionSettledAtMs = nowMs() + POSITION_SETTLE_MS;
        });
      }
    },
    async setTempo(rate: number) {
      const next = clampTempoRate(rate);
      if (next === snapshot.tempoRate) {
        return;
      }
      // fix the place in the song at the old tempo before the clock changes speed
      const positionSec = estimatePositionSec();
      restartClock(positionSec);
      snapshot = { ...snapshot, tempoRate: next, positionSec };
      emit();
      await reloadIfLoaded();
    },
    async setTimbre(timbre: MidiTimbre) {
      if (timbre === snapshot.timbre) {
        return;
      }
      snapshot = { ...snapshot, timbre };
      emit();
      await reloadIfLoaded();
    },
    async setOctaveShift(shift: number) {
      const next = clampOctaveShift(shift);
      if (next === snapshot.octaveShift) {
        return;
      }
      snapshot = { ...snapshot, octaveShift: next };
      emit();
      await reloadIfLoaded();
    },
    async setDrumMode(drumMode: DrumMode) {
      if (drumMode === snapshot.drumMode) {
        return;
      }
      snapshot = { ...snapshot, drumMode };
      emit();
      await reloadIfLoaded();
    },
    async setChordsEnabled(chordsEnabled: boolean) {
      if (chordsEnabled === snapshot.chordsEnabled) {
        return;
      }
      snapshot = { ...snapshot, chordsEnabled };
      emit();
      if (source?.harmony.accompaniment.length) {
        await reloadIfLoaded();
      }
    },
    async setChordVoice(chordVoice: ChordVoice) {
      if (chordVoice === snapshot.chordVoice) {
        return;
      }
      snapshot = { ...snapshot, chordVoice };
      emit();
      if (snapshot.chordsEnabled && source?.harmony.accompaniment.length) {
        await reloadIfLoaded();
      }
    },
    async setLoopEnabled(enabled: boolean) {
      if (enabled === snapshot.loopEnabled) {
        return;
      }
      snapshot = { ...snapshot, loopEnabled: enabled };
      emit();
      if (bridge && source) {
        await enqueue(() => bridge.setLoop(enabled));
      }
    },
  };
}

export type NativeMidiEngine = ReturnType<typeof createNativeMidiEngine>;

import { MidiSchedule, buildMidiSchedule } from "./midiParser";
import {
  clampTempoRate,
  clampPosition,
  computePositionFromContext,
  toContextTime,
} from "./midiTransport";
import { MIDI_GUIDE_MAX_FPS, PLAYER_POSITION_PUBLISH_FPS, shouldAdvanceFrame } from "../../domain/frameSync";
import { MidiHarmony } from "../../domain/midiHarmony";
import { MidiPitchGuideNote, toPitchGuideNotes } from "../../domain/midiPitchGuide";
import { assertMidiResponseSize } from "./midiSafety";
import { prepareWebPlaybackSession } from "./webPlaybackSession";
import {
  DEFAULT_DRUM_MODE,
  DrumMode,
  hasPercussion,
  isPercussionNote,
  taikoVoice,
} from "../../domain/midiPercussion";

export type MidiTimbre = "sine" | "triangle" | "square" | "sawtooth" | "piano";
export const MIN_OCTAVE_SHIFT = -2;
export const MAX_OCTAVE_SHIFT = 2;
/** The longest delay setTimeout takes; longer ones fire at once. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;
/** After this long without sound, the audio device is let go (and taken again on play). */
export const WEB_MIDI_IDLE_SUSPEND_MS = 30_000;

export type MidiPlaybackSnapshot = {
  isPlaying: boolean;
  uri?: string;
  error?: string;
  positionSec: number;
  durationSec: number;
  midiNotes?: MidiPitchGuideNote[];
  midiHarmony?: MidiHarmony;
  tempoRate: number;
  timbre: MidiTimbre;
  octaveShift: number;
  loopEnabled: boolean;
  /** How the drum part (very low notes) sounds. */
  drumMode: DrumMode;
  /** The loaded song has a drum part (so the setting is worth showing). */
  hasDrums: boolean;
  /** The estimated chords sound under the melody. */
  chordsEnabled: boolean;
};

type ActiveOscillator = {
  oscillator: AudioScheduledSourceNode;
  gain: GainNode;
};

function midiToFrequency(noteNumber: number) {
  return 440 * 2 ** ((noteNumber - 69) / 12);
}

function clampOctaveShift(shift: number) {
  const rounded = Math.round(shift);
  return Math.min(MAX_OCTAVE_SHIFT, Math.max(MIN_OCTAVE_SHIFT, rounded));
}

function resolveOscillatorType(timbre: MidiTimbre): OscillatorType {
  if (timbre === "piano") {
    return "triangle";
  }
  return timbre;
}

export class WebMidiEngine {
  private context: AudioContext | null = null;
  private timers: number[] = [];
  private active = new Set<ActiveOscillator>();
  private snapshot: MidiPlaybackSnapshot = {
    isPlaying: false,
    positionSec: 0,
    durationSec: 0,
    midiNotes: undefined,
    midiHarmony: undefined,
    tempoRate: 1,
    timbre: "triangle",
    octaveShift: 0,
    loopEnabled: false,
    drumMode: DEFAULT_DRUM_MODE,
    hasDrums: false,
    chordsEnabled: false,
  };
  private noiseBuffer: AudioBuffer | null = null;
  private listeners = new Set<(snapshot: MidiPlaybackSnapshot) => void>();
  private schedule: MidiSchedule | null = null;
  private ticker: number | null = null;
  private tickerLastTimestampMs: number | null = null;
  private playStartContextSec = 0;
  private playStartScoreSec = 0;
  /** Every play() gets a number; a load that finishes after a newer request is dropped. */
  private loadRequestId = 0;
  private loadAbort: AbortController | null = null;
  private positionListeners = new Set<(positionSec: number) => void>();
  private lastPublishedMs: number | null = null;
  private idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  /** A rest of the audio device was asked for; its state may still say "running" until it happens. */
  private idleSuspendRequested = false;
  /**
   * Every play, pause, resume and stop gets a number: a resume still waking the audio device
   * when a newer one of these came (e.g. 歌 chosen meanwhile) must not start the sound.
   */
  private transportRequestId = 0;

  private emit() {
    this.lastPublishedMs = null;
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
    this.emitPosition();
  }

  private emitPosition() {
    for (const listener of this.positionListeners) {
      listener(this.snapshot.positionSec);
    }
  }

  /** Cancels a song that is still being downloaded (its sound must never start). */
  private cancelLoad() {
    this.loadRequestId += 1;
    this.loadAbort?.abort();
    this.loadAbort = null;
  }

  private cancelIdleSuspend() {
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
  }

  /**
   * Nothing plays: after a while let the audio device rest (battery), as other players do. The
   * context is kept, not closed: a new one could not start without a tap on some browsers, and
   * the next song may start by itself.
   */
  private scheduleIdleSuspend() {
    this.cancelIdleSuspend();
    if (!this.context) {
      return;
    }
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = null;
      const context = this.context;
      if (context && !this.snapshot.isPlaying && context.state === "running") {
        this.idleSuspendRequested = true;
        void context.suspend().catch(() => undefined);
      }
    }, WEB_MIDI_IDLE_SUSPEND_MS);
  }

  /**
   * Makes sure the audio device runs. Also when a rest was asked for and has not happened yet
   * (the state still says "running"): calls are carried out in order, so this resume wins.
   */
  private async wakeContext(context: AudioContext) {
    if (this.idleSuspendRequested || (context.state !== "running" && context.state !== "closed")) {
      this.idleSuspendRequested = false;
      await context.resume();
    }
  }

  /** setTimeout, also for delays past its limit (about 24.8 days), which it would fire at once. */
  private setLongTimer(delayMs: number, callback: () => void) {
    if (delayMs > MAX_TIMER_DELAY_MS) {
      const timer = window.setTimeout(() => {
        this.timers = this.timers.filter((item) => item !== timer);
        this.setLongTimer(delayMs - MAX_TIMER_DELAY_MS, callback);
      }, MAX_TIMER_DELAY_MS);
      this.timers.push(timer);
      return;
    }
    this.timers.push(window.setTimeout(callback, Math.max(0, delayMs)));
  }

  private clearTimers() {
    for (const timer of this.timers) {
      window.clearTimeout(timer);
    }
    this.timers = [];
    if (this.ticker !== null) {
      window.cancelAnimationFrame(this.ticker);
      this.ticker = null;
    }
    this.tickerLastTimestampMs = null;
  }

  private stopAllVoices() {
    for (const node of this.active) {
      try {
        node.gain.gain.cancelScheduledValues(0);
        node.gain.gain.setValueAtTime(0, this.context?.currentTime ?? 0);
        node.oscillator.stop();
      } catch {
        // ignore individual voice errors on shutdown
      }
    }
    this.active.clear();
  }

  private ensureContext() {
    if (!this.context) {
      const browserGlobal = globalThis as typeof globalThis & {
        AudioContext?: new () => AudioContext;
        webkitAudioContext?: new () => AudioContext;
      };
      const AudioContextConstructor =
        browserGlobal.AudioContext ?? browserGlobal.webkitAudioContext;
      if (!AudioContextConstructor) {
        throw new Error("Web Audio API is not supported on this browser");
      }
      this.context = new AudioContextConstructor();
    }
    return this.context;
  }

  private runTickerFrame = (timestampMs: number) => {
    this.ticker = null;
    if (!this.snapshot.isPlaying || !this.context) {
      this.tickerLastTimestampMs = null;
      return;
    }

    if (shouldAdvanceFrame(this.tickerLastTimestampMs, timestampMs, MIDI_GUIDE_MAX_FPS)) {
      const positionSec = computePositionFromContext(
        this.playStartScoreSec,
        this.playStartContextSec,
        this.context.currentTime,
        this.snapshot.tempoRate,
        this.snapshot.durationSec
      );
      this.snapshot = { ...this.snapshot, positionSec };
      this.tickerLastTimestampMs = timestampMs;
      // the pitch guide follows every frame; the rest of the player only a few times a second
      if (shouldAdvanceFrame(this.lastPublishedMs, timestampMs, PLAYER_POSITION_PUBLISH_FPS)) {
        this.emit();
        this.lastPublishedMs = timestampMs;
      } else {
        this.emitPosition();
      }
    }

    this.ticker = window.requestAnimationFrame(this.runTickerFrame);
  };

  private startTicker() {
    if (this.ticker !== null || !this.context) {
      return;
    }
    this.tickerLastTimestampMs = null;
    this.ticker = window.requestAnimationFrame(this.runTickerFrame);
  }

  private applyEnvelope(gain: GainNode, noteStart: number, noteEnd: number, velocity: number) {
    const gainValue = Math.max(0.02, (velocity / 127) * 0.16);

    if (this.snapshot.timbre === "piano") {
      const decayAt = Math.min(noteStart + 0.18, noteEnd);
      gain.gain.setValueAtTime(0, noteStart);
      gain.gain.linearRampToValueAtTime(gainValue, noteStart + 0.005);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue * 0.12), decayAt);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);
      return;
    }

    gain.gain.setValueAtTime(0, noteStart);
    gain.gain.linearRampToValueAtTime(gainValue, noteStart + 0.01);
    gain.gain.linearRampToValueAtTime(0.0001, noteEnd);
  }

  private track(source: AudioScheduledSourceNode, gain: GainNode, extra: AudioNode[] = []) {
    const active = { oscillator: source, gain };
    this.active.add(active);
    source.onended = () => {
      this.active.delete(active);
      try {
        source.disconnect();
        gain.disconnect();
        for (const node of extra) {
          node.disconnect();
        }
      } catch {
        // ignore disconnect race
      }
    };
  }

  private getNoiseBuffer(context: AudioContext) {
    if (!this.noiseBuffer) {
      const length = Math.floor(context.sampleRate * 0.25);
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let index = 0; index < length; index += 1) {
        data[index] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  /** One drum hit: a falling sine (the body) plus a short noise burst (the stick). */
  private scheduleTaikoHit(context: AudioContext, at: number, velocity: number) {
    const voice = taikoVoice(velocity);

    const body = context.createOscillator();
    body.type = "sine";
    body.frequency.setValueAtTime(voice.bodyStartHz, at);
    body.frequency.exponentialRampToValueAtTime(voice.bodyEndHz, at + voice.bodySweepSec);
    const bodyGain = context.createGain();
    bodyGain.gain.setValueAtTime(0, at);
    bodyGain.gain.linearRampToValueAtTime(voice.bodyPeak, at + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, at + voice.bodyDecaySec);
    body.connect(bodyGain);
    bodyGain.connect(context.destination);
    body.start(at);
    body.stop(at + voice.bodyDecaySec + 0.05);
    this.track(body, bodyGain);

    const noise = context.createBufferSource();
    noise.buffer = this.getNoiseBuffer(context);
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(voice.noiseHz, at);
    filter.Q.setValueAtTime(0.9, at);
    const noiseGain = context.createGain();
    noiseGain.gain.setValueAtTime(0, at);
    noiseGain.gain.linearRampToValueAtTime(voice.noisePeak, at + 0.002);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, at + voice.noiseDecaySec);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(context.destination);
    noise.start(at);
    noise.stop(at + voice.noiseDecaySec + 0.03);
    this.track(noise, noiseGain, [filter]);
  }

  private scheduleNote(
    context: AudioContext,
    note: { noteNumber: number; velocity: number; startSec: number; endSec: number },
    startScoreSec: number,
    startContextSec: number,
  ) {
    const tempoRate = this.snapshot.tempoRate;
    const noteStart = toContextTime(Math.max(note.startSec, startScoreSec), startScoreSec, startContextSec, tempoRate);
    const noteEnd = toContextTime(note.endSec, startScoreSec, startContextSec, tempoRate);

    const oscillator = context.createOscillator();
    oscillator.type = resolveOscillatorType(this.snapshot.timbre);
    oscillator.frequency.setValueAtTime(midiToFrequency(note.noteNumber + this.snapshot.octaveShift * 12), noteStart);

    const gain = context.createGain();
    this.applyEnvelope(gain, noteStart, noteEnd, note.velocity);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteEnd + 0.02);
    this.track(oscillator, gain);
  }

  private scheduleFromPosition(positionSec: number) {
    if (!this.schedule || !this.context) {
      return;
    }

    const startScoreSec = clampPosition(positionSec, this.schedule.durationSec);
    const startContextSec = this.context.currentTime + 0.02;
    const tempoRate = this.snapshot.tempoRate;
    this.playStartScoreSec = startScoreSec;
    this.playStartContextSec = startContextSec;

    for (const note of this.schedule.notes) {
      if (note.endSec <= startScoreSec) {
        continue;
      }

      if (isPercussionNote(note) && this.snapshot.drumMode !== "original") {
        // a drum hit is a single moment: only play hits that are still ahead
        if (this.snapshot.drumMode === "taiko" && note.startSec >= startScoreSec) {
          const hitAt = toContextTime(note.startSec, startScoreSec, startContextSec, tempoRate);
          this.scheduleTaikoHit(this.context, hitAt, note.velocity);
        }
        continue;
      }

      this.scheduleNote(this.context, note, startScoreSec, startContextSec);
    }
    if (this.snapshot.chordsEnabled) {
      for (const note of this.schedule.harmony.accompaniment) {
        if (note.endSec > startScoreSec) {
          this.scheduleNote(this.context, note, startScoreSec, startContextSec);
        }
      }
    }

    const remainingSec = Math.max(0, (this.schedule.durationSec - startScoreSec) / tempoRate);
    const finishDelayMs = remainingSec * 1000 + 30;
    this.setLongTimer(finishDelayMs, () => {
      this.stopAllVoices();
      if (this.snapshot.loopEnabled) {
        this.clearTimers();
        this.snapshot = {
          ...this.snapshot,
          isPlaying: true,
          positionSec: 0,
        };
        this.scheduleFromPosition(0);
        this.startTicker();
        this.emit();
        return;
      }
      this.snapshot = {
        ...this.snapshot,
        isPlaying: false,
        positionSec: this.snapshot.durationSec,
      };
      this.emit();
      this.scheduleIdleSuspend();
    });
  }

  async play(uri: string, year?: number) {
    // A song still downloading for an earlier request is dropped, so two never sound together.
    this.cancelLoad();
    const requestId = this.loadRequestId;
    const abort = typeof AbortController === "function" ? new AbortController() : null;
    this.loadAbort = abort;
    // a resume still waking the audio device for the previous song is cancelled too
    this.transportRequestId += 1;
    const isCurrent = () => requestId === this.loadRequestId;

    this.cancelIdleSuspend();
    this.clearTimers();
    this.stopAllVoices();
    // nothing to resume while the new song loads (resume() would start the previous one)
    this.schedule = null;
    this.snapshot = {
      ...this.snapshot,
      uri,
      error: undefined,
      isPlaying: false,
      positionSec: 0,
      durationSec: 0,
      midiNotes: undefined,
      midiHarmony: undefined,
    };
    this.emit();

    try {
      await prepareWebPlaybackSession("web");
      if (!isCurrent()) {
        return;
      }
      const context = this.ensureContext();
      await this.wakeContext(context);
      if (!isCurrent()) {
        return;
      }
      const response = await fetch(uri, abort ? { signal: abort.signal } : undefined);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      assertMidiResponseSize(response);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!isCurrent()) {
        return;
      }
      const schedule = buildMidiSchedule(bytes, year);
      this.schedule = schedule;
      this.snapshot = {
        ...this.snapshot,
        uri,
        error: undefined,
        isPlaying: true,
        positionSec: 0,
        durationSec: schedule.durationSec,
        hasDrums: hasPercussion(schedule.notes),
        midiNotes: toPitchGuideNotes(schedule.notes),
        midiHarmony: schedule.harmony,
      };
      this.scheduleFromPosition(0);
      this.startTicker();
      this.emit();
    } catch (error) {
      if (!isCurrent()) {
        // stopped or replaced while loading: the cancelled download is not a failure
        return;
      }
      this.schedule = null;
      this.snapshot = {
        ...this.snapshot,
        isPlaying: false,
        uri,
        midiNotes: undefined,
        midiHarmony: undefined,
        error: error instanceof Error ? error.message : "midi playback failed",
      };
      this.emit();
      throw error;
    } finally {
      if (this.loadAbort === abort) {
        this.loadAbort = null;
      }
    }
  }

  async pause() {
    // also cancels a resume that is still waking the audio device
    this.transportRequestId += 1;
    if (!this.context || !this.snapshot.isPlaying) {
      return;
    }
    const positionSec = computePositionFromContext(
      this.playStartScoreSec,
      this.playStartContextSec,
      this.context.currentTime,
      this.snapshot.tempoRate,
      this.snapshot.durationSec
    );
    this.clearTimers();
    this.stopAllVoices();
    this.snapshot = { ...this.snapshot, isPlaying: false, positionSec };
    this.emit();
    this.scheduleIdleSuspend();
  }

  async resume() {
    if (!this.context || this.snapshot.isPlaying || !this.schedule) {
      return;
    }
    this.cancelIdleSuspend();
    const schedule = this.schedule;
    const transportId = ++this.transportRequestId;
    await prepareWebPlaybackSession("web");
    await this.wakeContext(this.context);
    if (transportId !== this.transportRequestId || this.schedule !== schedule || this.snapshot.isPlaying) {
      // another song, a pause, a stop or another resume came while the audio device woke up
      return;
    }
    this.snapshot = { ...this.snapshot, isPlaying: true };
    this.scheduleFromPosition(this.snapshot.positionSec);
    this.startTicker();
    this.emit();
  }

  async stop() {
    this.cancelLoad();
    this.transportRequestId += 1;
    this.clearTimers();
    this.stopAllVoices();
    this.snapshot = {
      ...this.snapshot,
      isPlaying: false,
      positionSec: 0,
    };
    this.emit();
    this.scheduleIdleSuspend();
  }

  async seek(positionSec: number) {
    const nextPosition = clampPosition(positionSec, this.snapshot.durationSec);
    if (!this.schedule) {
      this.snapshot = { ...this.snapshot, positionSec: nextPosition };
      this.emit();
      return;
    }

    if (!this.snapshot.isPlaying) {
      this.snapshot = { ...this.snapshot, positionSec: nextPosition };
      this.emit();
      return;
    }

    this.clearTimers();
    this.stopAllVoices();
    this.snapshot = { ...this.snapshot, positionSec: nextPosition };
    this.scheduleFromPosition(nextPosition);
    this.startTicker();
    this.emit();
  }

  async setTempo(rate: number) {
    const nextRate = clampTempoRate(rate);
    if (Math.abs(nextRate - this.snapshot.tempoRate) < 0.001) {
      return;
    }

    const wasPlaying = this.snapshot.isPlaying;
    if (this.context && wasPlaying) {
      await this.pause();
    }
    this.snapshot = { ...this.snapshot, tempoRate: nextRate };
    if (wasPlaying) {
      await this.resume();
      return;
    }
    this.emit();
  }

  async setTimbre(timbre: MidiTimbre) {
    if (this.snapshot.timbre === timbre) {
      return;
    }
    const wasPlaying = this.snapshot.isPlaying;
    if (this.context && wasPlaying) {
      await this.pause();
    }
    this.snapshot = { ...this.snapshot, timbre };
    if (wasPlaying) {
      await this.resume();
      return;
    }
    this.emit();
  }

  async setOctaveShift(shift: number) {
    const nextShift = clampOctaveShift(shift);
    if (nextShift === this.snapshot.octaveShift) {
      return;
    }
    const wasPlaying = this.snapshot.isPlaying;
    if (this.context && wasPlaying) {
      await this.pause();
    }
    this.snapshot = { ...this.snapshot, octaveShift: nextShift };
    if (wasPlaying) {
      await this.resume();
      return;
    }
    this.emit();
  }

  async setDrumMode(drumMode: DrumMode) {
    if (this.snapshot.drumMode === drumMode) {
      return;
    }
    const wasPlaying = this.snapshot.isPlaying;
    if (this.context && wasPlaying) {
      await this.pause();
    }
    this.snapshot = { ...this.snapshot, drumMode };
    if (wasPlaying) {
      await this.resume();
      return;
    }
    this.emit();
  }

  async setChordsEnabled(chordsEnabled: boolean) {
    if (this.snapshot.chordsEnabled === chordsEnabled) {
      return;
    }
    // a song without estimated chords sounds the same: no need to start its notes again
    const wasPlaying = this.snapshot.isPlaying && Boolean(this.schedule?.harmony.accompaniment.length);
    if (this.context && wasPlaying) {
      await this.pause();
    }
    this.snapshot = { ...this.snapshot, chordsEnabled };
    if (wasPlaying) {
      await this.resume();
      return;
    }
    this.emit();
  }

  async setLoopEnabled(enabled: boolean) {
    if (this.snapshot.loopEnabled === enabled) {
      return;
    }
    this.snapshot = { ...this.snapshot, loopEnabled: enabled };
    this.emit();
  }

  subscribe(listener: (snapshot: MidiPlaybackSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The position at every frame (for the pitch guide); subscribe() hears it a few times a second. */
  subscribePosition(listener: (positionSec: number) => void) {
    this.positionListeners.add(listener);
    return () => {
      this.positionListeners.delete(listener);
    };
  }

  getSnapshot() {
    return this.snapshot;
  }
}

import { MidiSchedule, buildMidiSchedule } from "./midiParser";
import {
  clampTempoRate,
  clampPosition,
  computePositionFromContext,
  toContextTime,
} from "./midiTransport";
import { MIDI_GUIDE_MAX_FPS, PLAYER_POSITION_PUBLISH_FPS, shouldAdvanceFrame } from "../../domain/frameSync";
import { ChordVoice, DEFAULT_CHORD_VOICE } from "../../domain/chordVoice";
import { AccompanimentNote, MidiHarmony } from "../../domain/midiHarmony";
import { MidiPitchGuideNote, toPitchGuideNotes } from "../../domain/midiPitchGuide";
import { pluckedString } from "../../domain/pluckedString";
import { assertMidiResponseSize } from "./midiSafety";
import { answersWithin, hasUserGesture, isPageHidden, isWebKit, watchPage } from "./webPage";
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
/** How long the audio device may take to wake up. After this it is given up for a new one. */
const WAKE_LIMIT_MS = 1500;
/** On iPhone, waking the device in the very moment the page comes back often fails. */
const RETURN_DELAY_MS = 250;
/** The song counts as stopped when the clock of the device stands still this long. */
const CLOCK_STUCK_MS = 2000;
/** Frames further apart than this: the page was out of sight in between, the clock was not watched. */
const FRAME_GAP_MS = 500;
/** This much of a song may be left when its timer rings (the clocks differ a little). */
const END_TOLERANCE_SEC = 0.1;
export const WEB_AUDIO_ASLEEP_MESSAGE = "音を出す準備ができませんでした。もう一度再生を押してください。";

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
  /** What they are played with. */
  chordVoice: ChordVoice;
};

/** A string is given up after this long: at any usual tempo it has been struck again by then. */
const STRING_SEC = 3;
/** How much louder a string of the guitar has to be than a waveform of the same velocity. */
const STRING_LEVEL = 2.2;
/** The strength of the overtones, from the first: waveforms made for the chords alone. */
const CHORD_OVERTONES = {
  piano: [1, 0.5, 0.28, 0.16, 0.1, 0.06, 0.04],
  organ: [1, 0.55, 0.4, 0.28, 0.12, 0.16, 0.05, 0.12],
};
/** How long a chord of the piano sounds until a twentieth of it is left. */
const PIANO_CHORD_SEC = 2.6;
/** A chord ends softly: cut off at once it would click. */
const RELEASE_SEC = 0.05;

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
    chordVoice: DEFAULT_CHORD_VOICE,
  };
  private noiseBuffer: AudioBuffer | null = null;
  /** The strings of the guitar worked out so far, by pitch, and the waveforms of the other voices. */
  private stringBuffers = new Map<number, AudioBuffer>();
  private chordWaves = new Map<string, PeriodicWave>();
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
  /**
   * The audio device may be broken: on iPhone, after another app was in front, it can say
   * "running" and stay silent, with its clock standing still or even moving. Nothing tells the
   * silent one from a good one, so the next tap takes a new device.
   */
  private contextSuspect = false;
  /** Plays and resumes on their way to a sound: the device must not be put to rest under them. */
  private starting = 0;
  /** The clock of the device as last seen, and when it last moved (time of the frame). */
  private clockSec = 0;
  private clockMovedAtMs: number | null = null;
  private lastFrameMs = 0;

  constructor() {
    watchPage(this.onPageHidden, this.onPageVisible);
  }

  private onPageHidden = () => {
    const context = this.context;
    if (!context || this.snapshot.isPlaying || this.starting > 0 || context.state !== "running") {
      return;
    }
    // at rest before iOS takes the sound away, the device wakes up again more reliably
    this.cancelIdleSuspend();
    this.idleSuspendRequested = true;
    void context.suspend().catch(() => undefined);
  };

  private onPageVisible = () => {
    if (!this.context || !isWebKit()) {
      return;
    }
    this.contextSuspect = true;
    if (this.snapshot.isPlaying) {
      void this.revive();
    }
  };

  /**
   * The page came back while a song plays: the device is put to rest and woken, which brings the
   * sound back where iOS had cut it. If it does not wake, the song is shown as paused.
   */
  private async revive() {
    const context = this.context;
    const transportId = ++this.transportRequestId;
    const isCurrent = () =>
      transportId === this.transportRequestId && this.context === context && this.snapshot.isPlaying;
    await new Promise((resolve) => setTimeout(resolve, RETURN_DELAY_MS));
    if (!context || !isCurrent()) {
      return;
    }
    this.idleSuspendRequested = true;
    await answersWithin(context.suspend(), RETURN_DELAY_MS);
    if (!isCurrent()) {
      return;
    }
    const awake = await this.wakeContext(context);
    if (!isCurrent()) {
      return;
    }
    if (!awake) {
      await this.pause();
      return;
    }
    // the timers ran on while the device rested: start again from where its clock is
    const positionSec = this.positionNow();
    this.clearTimers();
    this.stopAllVoices();
    this.snapshot = { ...this.snapshot, positionSec };
    this.scheduleFromPosition(positionSec);
    this.startTicker();
    this.emit();
  }

  private positionNow() {
    return computePositionFromContext(
      this.playStartScoreSec,
      this.playStartContextSec,
      this.context?.currentTime ?? this.playStartContextSec,
      this.snapshot.tempoRate,
      this.snapshot.durationSec,
    );
  }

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
   * False when it does not wake up.
   */
  private async wakeContext(context: AudioContext) {
    if (context.state === "closed") {
      return false;
    }
    if (this.idleSuspendRequested || context.state !== "running") {
      this.idleSuspendRequested = false;
      await answersWithin(context.resume(), WAKE_LIMIT_MS);
    }
    return (context.state as string) === "running";
  }

  /** Lets go of the audio device; the next sound takes a new one. */
  private discardContext() {
    const context = this.context;
    this.stopAllVoices();
    this.cancelIdleSuspend();
    this.context = null;
    this.noiseBuffer = null;
    this.stringBuffers.clear();
    this.chordWaves.clear();
    this.contextSuspect = false;
    this.idleSuspendRequested = false;
    if (context) {
      context.onstatechange = null;
      if (context.state !== "closed") {
        // also frees it: a browser gives a page only a few of them
        void context.close().catch(() => undefined);
      }
    }
  }

  /**
   * An audio device that runs, a new one where the old one may be broken or does not answer.
   * `isCurrent`: a request overtaken by a newer one leaves the device to that one.
   */
  private async acquireContext(isCurrent: () => boolean) {
    // without a tap a new device would not start: then the old one gets its chance
    if (this.context && (this.context.state === "closed" || (this.contextSuspect && hasUserGesture()))) {
      this.discardContext();
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const context = this.ensureContext();
      if ((await this.wakeContext(context)) || !isCurrent()) {
        return;
      }
      if (this.context === context) {
        this.discardContext();
      }
    }
    throw new Error(WEB_AUDIO_ASLEEP_MESSAGE);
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
      const context = new AudioContextConstructor();
      context.onstatechange = () => {
        // only on iPhone: a call or another app took the sound
        if ((context.state as string) === "interrupted" && this.context === context) {
          this.contextSuspect = true;
        }
      };
      this.context = context;
    }
    return this.context;
  }

  private runTickerFrame = (timestampMs: number) => {
    this.ticker = null;
    if (!this.snapshot.isPlaying || !this.context) {
      this.tickerLastTimestampMs = null;
      return;
    }

    if (this.isClockStuck(this.context.currentTime, timestampMs)) {
      // no sound comes out: show a pause, so that the next tap plays on (with a new device)
      this.contextSuspect = true;
      void this.pause();
      return;
    }

    if (shouldAdvanceFrame(this.tickerLastTimestampMs, timestampMs, MIDI_GUIDE_MAX_FPS)) {
      const positionSec = this.positionNow();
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

  private isClockStuck(clockSec: number, timestampMs: number) {
    const watched = !isPageHidden() && this.clockMovedAtMs !== null && timestampMs - this.lastFrameMs < FRAME_GAP_MS;
    this.lastFrameMs = timestampMs;
    if (!watched || clockSec !== this.clockSec) {
      this.clockSec = clockSec;
      this.clockMovedAtMs = timestampMs;
      return false;
    }
    return timestampMs - this.clockMovedAtMs! > CLOCK_STUCK_MS;
  }

  private startTicker() {
    if (this.ticker !== null || !this.context) {
      return;
    }
    this.tickerLastTimestampMs = null;
    this.clockMovedAtMs = null;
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

  /** The notes the chords are played with now; none when they are silent. */
  private chordNotes(): AccompanimentNote[] {
    const harmony = this.schedule?.harmony;
    if (!harmony || !this.snapshot.chordsEnabled) {
      return [];
    }
    return this.snapshot.chordVoice === "guitar" ? harmony.strummed : harmony.accompaniment;
  }

  private getStringBuffer(context: AudioContext, noteNumber: number) {
    let buffer = this.stringBuffers.get(noteNumber);
    if (!buffer) {
      const sound = pluckedString(midiToFrequency(noteNumber), context.sampleRate, STRING_SEC);
      buffer = context.createBuffer(1, sound.length, context.sampleRate);
      buffer.getChannelData(0).set(sound);
      this.stringBuffers.set(noteNumber, buffer);
    }
    return buffer;
  }

  private getChordWave(context: AudioContext, voice: keyof typeof CHORD_OVERTONES) {
    let wave = this.chordWaves.get(voice);
    if (!wave) {
      const sines = new Float32Array([0, ...CHORD_OVERTONES[voice]]);
      wave = context.createPeriodicWave(new Float32Array(sines.length), sines);
      this.chordWaves.set(voice, wave);
    }
    return wave;
  }

  /** One note of a chord, with the voice chosen for the chords. */
  private scheduleChordNote(
    context: AudioContext,
    note: AccompanimentNote,
    startScoreSec: number,
    startContextSec: number,
  ) {
    const voice = this.snapshot.chordVoice;
    if (voice === "melody") {
      this.scheduleNote(context, note, startScoreSec, startContextSec);
      return;
    }
    const tempoRate = this.snapshot.tempoRate;
    const noteStart = toContextTime(Math.max(note.startSec, startScoreSec), startScoreSec, startContextSec, tempoRate);
    const noteEnd = toContextTime(note.endSec, startScoreSec, startContextSec, tempoRate);
    /** The song goes on in the middle of the chord: it has been sounding for this long. */
    const soundedSec = Math.max(0, startScoreSec - note.startSec) / tempoRate;
    const noteNumber = note.noteNumber + this.snapshot.octaveShift * 12;
    const level = (note.velocity / 127) * 0.16;
    const gain = context.createGain();
    gain.connect(context.destination);
    gain.gain.setValueAtTime(0, noteStart);

    if (voice === "guitar") {
      const peak = level * STRING_LEVEL;
      // the pluck itself must stay sharp: only a string taken up in the middle is faded in
      gain.gain.linearRampToValueAtTime(peak, noteStart + (soundedSec > 0 ? 0.01 : 0.001));
      gain.gain.setValueAtTime(peak, noteEnd);
      gain.gain.linearRampToValueAtTime(0, noteEnd + RELEASE_SEC);
      const string = context.createBufferSource();
      string.buffer = this.getStringBuffer(context, noteNumber);
      string.connect(gain);
      string.start(noteStart, soundedSec);
      string.stop(noteEnd + RELEASE_SEC);
      this.track(string, gain);
      return;
    }

    const oscillator = context.createOscillator();
    oscillator.setPeriodicWave(this.getChordWave(context, voice));
    oscillator.frequency.setValueAtTime(midiToFrequency(noteNumber), noteStart);
    if (voice === "piano") {
      const left = (sec: number) => 2 * level * 0.05 ** (sec / PIANO_CHORD_SEC);
      gain.gain.linearRampToValueAtTime(left(soundedSec), noteStart + 0.005);
      gain.gain.exponentialRampToValueAtTime(left(soundedSec + noteEnd - noteStart), Math.max(noteEnd, noteStart + 0.006));
    } else {
      gain.gain.linearRampToValueAtTime(level, noteStart + 0.03);
      gain.gain.setValueAtTime(level, Math.max(noteEnd, noteStart + 0.03));
    }
    gain.gain.linearRampToValueAtTime(0, noteEnd + RELEASE_SEC);
    oscillator.connect(gain);
    oscillator.start(noteStart);
    oscillator.stop(noteEnd + RELEASE_SEC);
    this.track(oscillator, gain);
  }

  private scheduleFromPosition(positionSec: number) {
    if (!this.schedule || !this.context) {
      return;
    }

    const startScoreSec = clampPosition(positionSec, this.schedule.durationSec);
    const chordNotes = this.chordNotes().filter((note) => note.endSec > startScoreSec);
    if (this.snapshot.chordVoice === "guitar") {
      // worked out before the clock is read: it runs on meanwhile, past the first notes
      for (const note of chordNotes) {
        this.getStringBuffer(this.context, note.noteNumber + this.snapshot.octaveShift * 12);
      }
    }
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
    for (const note of chordNotes) {
      this.scheduleChordNote(this.context, note, startScoreSec, startContextSec);
    }

    this.finishAfter(startScoreSec);
  }

  /** Ends the song (or starts it over) when the rest of it from this position has sounded. */
  private finishAfter(positionSec: number) {
    const remainingSec = Math.max(0, (this.snapshot.durationSec - positionSec) / this.snapshot.tempoRate);
    this.setLongTimer(remainingSec * 1000 + 30, () => {
      const reachedSec = this.positionNow();
      if (this.snapshot.durationSec - reachedSec > END_TOLERANCE_SEC) {
        // the device stood still meanwhile: the song is not over yet
        this.finishAfter(reachedSec);
        return;
      }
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

    this.starting += 1;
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
      await this.acquireContext(isCurrent);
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
      this.starting -= 1;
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
    const positionSec = this.positionNow();
    this.clearTimers();
    this.stopAllVoices();
    this.snapshot = { ...this.snapshot, isPlaying: false, positionSec };
    this.emit();
    this.scheduleIdleSuspend();
  }

  async resume() {
    if (this.snapshot.isPlaying || !this.schedule) {
      return;
    }
    this.cancelIdleSuspend();
    const schedule = this.schedule;
    const transportId = ++this.transportRequestId;
    // another song, a pause, a stop or another resume may come while the audio device wakes up
    const isCurrent = () =>
      transportId === this.transportRequestId && this.schedule === schedule && !this.snapshot.isPlaying;
    this.starting += 1;
    try {
      await prepareWebPlaybackSession("web");
      await this.acquireContext(isCurrent);
    } catch (error) {
      if (isCurrent()) {
        // shown in the player; the next tap loads the song again
        this.snapshot = { ...this.snapshot, error: error instanceof Error ? error.message : WEB_AUDIO_ASLEEP_MESSAGE };
        this.emit();
      }
      return;
    } finally {
      this.starting -= 1;
    }
    if (!isCurrent()) {
      return;
    }
    this.snapshot = { ...this.snapshot, isPlaying: true, error: undefined };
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

    if (this.contextSuspect && hasUserGesture()) {
      // the song may be playing in silence: go on from there with a new device
      await this.pause();
      this.snapshot = { ...this.snapshot, positionSec: nextPosition };
      await this.resume();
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

  async setChordVoice(chordVoice: ChordVoice) {
    if (this.snapshot.chordVoice === chordVoice) {
      return;
    }
    const wasPlaying = this.snapshot.isPlaying && this.chordNotes().length > 0;
    if (this.context && wasPlaying) {
      await this.pause();
    }
    this.snapshot = { ...this.snapshot, chordVoice };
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

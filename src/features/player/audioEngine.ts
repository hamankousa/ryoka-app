import { Audio, AVPlaybackStatus, AVPlaybackStatusToSet } from "expo-av";
import { Platform } from "react-native";

import { MidiPitchGuideNote } from "../../domain/midiPitchGuide";
import { isMidiUrl } from "./audioSource";
import {
  createNativeMidiEngine,
  NativeMidiEngine,
  NATIVE_MIDI_UNSUPPORTED_MESSAGE,
} from "./nativeMidiEngine";
import { buildMidiSchedule } from "./midiParser";
import { MidiTimbre, WebMidiEngine } from "./webMidiEngine";
import { prepareWebPlaybackSession } from "./webPlaybackSession";
import { DEFAULT_DRUM_MODE, DrumMode, melodyNotesOnly } from "../../domain/midiPercussion";

type BackendType = "expo" | "web-midi" | "native-midi";

export type PlaybackSnapshot = {
  backend: BackendType;
  isPlaying: boolean;
  uri?: string;
  error?: string;
  positionSec: number;
  durationSec: number;
  midiNotes?: MidiPitchGuideNote[];
  tempoRate: number;
  timbre: MidiTimbre;
  octaveShift: number;
  loopEnabled: boolean;
  canSeek: boolean;
  canLoop: boolean;
  canControlTempo: boolean;
  canControlTimbre: boolean;
  canControlOctave: boolean;
  /** Drum part handling (web MIDI only for now). */
  drumMode: DrumMode;
  hasDrums: boolean;
  canControlDrums: boolean;
};

export class AudioEngine {
  private sound: Audio.Sound | null = null;
  private snapshot: PlaybackSnapshot = {
    backend: "expo",
    isPlaying: false,
    positionSec: 0,
    durationSec: 0,
    midiNotes: undefined,
    tempoRate: 1,
    timbre: "triangle",
    octaveShift: 0,
    loopEnabled: false,
    canSeek: true,
    canLoop: true,
    canControlTempo: false,
    canControlTimbre: false,
    canControlOctave: false,
    drumMode: DEFAULT_DRUM_MODE,
    hasDrums: false,
    canControlDrums: false,
  };
  private listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  private webMidi: WebMidiEngine;
  private nativeMidi: NativeMidiEngine;
  private activeBackend: BackendType = "expo";
  private midiNotesCache = new Map<string, MidiPitchGuideNote[]>();
  private playRequestId = 0;

  constructor({
    webMidi = new WebMidiEngine(),
    nativeMidi = createNativeMidiEngine(),
  }: {
    webMidi?: WebMidiEngine;
    nativeMidi?: NativeMidiEngine;
  } = {}) {
    this.webMidi = webMidi;
    this.nativeMidi = nativeMidi;

    this.webMidi.subscribe((snapshot) => {
      if (this.activeBackend !== "web-midi") {
        return;
      }
      this.snapshot = {
        ...this.snapshot,
        backend: "web-midi",
        drumMode: snapshot.drumMode,
        hasDrums: snapshot.hasDrums,
        canControlDrums: true,
        isPlaying: snapshot.isPlaying,
        uri: snapshot.uri,
        error: snapshot.error,
        positionSec: snapshot.positionSec,
        durationSec: snapshot.durationSec,
        midiNotes: snapshot.midiNotes,
        tempoRate: snapshot.tempoRate,
        timbre: snapshot.timbre,
        octaveShift: snapshot.octaveShift,
        loopEnabled: snapshot.loopEnabled,
        canSeek: true,
        canLoop: true,
        canControlTempo: true,
        canControlTimbre: true,
        canControlOctave: true,
      };
      this.emit();
    });

    this.nativeMidi.subscribe((snapshot) => {
      if (this.activeBackend !== "native-midi") {
        return;
      }
      this.snapshot = {
        ...this.snapshot,
        backend: "native-midi",
        canControlDrums: false,
        isPlaying: snapshot.isPlaying,
        uri: snapshot.uri,
        error: snapshot.error,
        positionSec: snapshot.positionSec,
        durationSec: snapshot.durationSec,
        midiNotes: snapshot.midiNotes,
        tempoRate: snapshot.tempoRate,
        timbre: snapshot.timbre,
        octaveShift: snapshot.octaveShift,
        loopEnabled: snapshot.loopEnabled,
        canSeek: true,
        canLoop: true,
        canControlTempo: true,
        canControlTimbre: true,
        canControlOctave: true,
      };
      this.emit();
    });
  }

  private emit() {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private onStatusUpdate = (status: AVPlaybackStatus) => {
    if (this.activeBackend !== "expo") {
      return;
    }
    if (!status.isLoaded) {
      if (status.error) {
        this.snapshot = { ...this.snapshot, error: status.error, isPlaying: false };
        this.emit();
      }
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      backend: "expo",
      isPlaying: status.isPlaying,
      positionSec: status.positionMillis / 1000,
      durationSec: (status.durationMillis ?? 0) / 1000,
      midiNotes: isMidiUrl(this.snapshot.uri ?? "") ? this.snapshot.midiNotes : undefined,
      canSeek: true,
      canLoop: true,
      canControlTempo: false,
      canControlTimbre: false,
      canControlOctave: false,
      canControlDrums: false,
    };
    this.emit();
  };

  private async ensureAudioMode() {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
      playsInSilentModeIOS: true,
      playThroughEarpieceAndroid: false,
    });
  }

  private async stopExpoSound() {
    if (!this.sound) {
      return;
    }
    try {
      await this.sound.stopAsync();
    } catch {
      // ignore stop errors when unloading
    }
    await this.sound.unloadAsync();
    this.sound = null;
  }

  private async readMidiNotes(uri: string) {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const schedule = buildMidiSchedule(bytes);
    return melodyNotesOnly(schedule.notes).map((note) => ({
      noteNumber: note.noteNumber,
      startSec: note.startSec,
      endSec: note.endSec,
    }));
  }

  private async loadMidiNotesForPlayback(uri: string, requestId: number, backend: BackendType) {
    if (!isMidiUrl(uri)) {
      return;
    }

    const cached = this.midiNotesCache.get(uri);
    if (cached) {
      if (
        this.activeBackend === backend &&
        this.playRequestId === requestId &&
        this.snapshot.uri === uri &&
        !this.snapshot.midiNotes
      ) {
        this.snapshot = { ...this.snapshot, midiNotes: cached };
        this.emit();
      }
      return;
    }

    try {
      const midiNotes = await this.readMidiNotes(uri);
      this.midiNotesCache.set(uri, midiNotes);
      if (
        this.activeBackend === backend &&
        this.playRequestId === requestId &&
        this.snapshot.uri === uri
      ) {
        this.snapshot = { ...this.snapshot, midiNotes };
        this.emit();
      }
    } catch {
      // note parsing errors should not break playback.
    }
  }

  private async useWebMidiIfNeeded(uri: string, requestId: number) {
    const shouldUseWebMidi = Platform.OS === "web" && isMidiUrl(uri);
    if (!shouldUseWebMidi) {
      return false;
    }

    this.activeBackend = "web-midi";
    await this.stopExpoSound();
    await this.nativeMidi.stop();
    await this.webMidi.setLoopEnabled(this.snapshot.loopEnabled);
    await this.webMidi.setTempo(this.snapshot.tempoRate);
    await this.webMidi.setTimbre(this.snapshot.timbre);
    await this.webMidi.setOctaveShift(this.snapshot.octaveShift);
    await this.webMidi.play(uri);
    void this.loadMidiNotesForPlayback(uri, requestId, "web-midi");
    return true;
  }

  private async useNativeMidiIfNeeded(uri: string, requestId: number) {
    const shouldUseNativeMidi = Platform.OS !== "web" && isMidiUrl(uri);
    if (!shouldUseNativeMidi) {
      return false;
    }

    if (!this.nativeMidi.isSupported()) {
      throw new Error(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
    }

    this.activeBackend = "native-midi";
    await this.stopExpoSound();
    await this.webMidi.stop();
    await this.nativeMidi.setLoopEnabled(this.snapshot.loopEnabled);
    await this.nativeMidi.setTempo(this.snapshot.tempoRate);
    await this.nativeMidi.setTimbre(this.snapshot.timbre);
    await this.nativeMidi.setOctaveShift(this.snapshot.octaveShift);
    await this.nativeMidi.play(uri);
    void this.loadMidiNotesForPlayback(uri, requestId, "native-midi");
    return true;
  }

  private resolveInitialStatus(uri: string): AVPlaybackStatusToSet {
    const base: AVPlaybackStatusToSet = {
      shouldPlay: true,
      isLooping: this.snapshot.loopEnabled,
      progressUpdateIntervalMillis: 250,
    };

    if (Platform.OS === "android" && isMidiUrl(uri)) {
      return {
        ...base,
        androidImplementation: "MediaPlayer",
      };
    }

    return base;
  }

  async play(uri: string) {
    const requestId = ++this.playRequestId;
    await prepareWebPlaybackSession();

    if (await this.useWebMidiIfNeeded(uri, requestId)) {
      return;
    }

    if (await this.useNativeMidiIfNeeded(uri, requestId)) {
      return;
    }

    await this.ensureAudioMode();

    try {
      this.activeBackend = "expo";
      await this.webMidi.stop();
      await this.nativeMidi.stop();
      await this.stopExpoSound();

      const created = await Audio.Sound.createAsync(
        { uri },
        this.resolveInitialStatus(uri),
        this.onStatusUpdate
      );
      this.sound = created.sound;
      this.snapshot = {
        ...this.snapshot,
        backend: "expo",
        isPlaying: true,
        uri,
        error: undefined,
        positionSec: 0,
        durationSec: 0,
        midiNotes: isMidiUrl(uri) ? this.midiNotesCache.get(uri) : undefined,
        canSeek: true,
        canLoop: true,
        canControlTempo: false,
        canControlTimbre: false,
        canControlOctave: false,
      };
      this.emit();
      void this.loadMidiNotesForPlayback(uri, requestId, "expo");
    } catch (error) {
      this.snapshot = {
        ...this.snapshot,
        backend: "expo",
        isPlaying: false,
        midiNotes: undefined,
        error: error instanceof Error ? error.message : "playback failed",
      };
      this.emit();
      throw error;
    }
  }

  async pause() {
    if (this.activeBackend === "web-midi") {
      await this.webMidi.pause();
      return;
    }

    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.pause();
      return;
    }

    if (!this.sound) {
      return;
    }

    await this.sound.pauseAsync();
  }

  async resume() {
    await prepareWebPlaybackSession();

    if (this.activeBackend === "web-midi") {
      await this.webMidi.resume();
      return;
    }

    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.resume();
      return;
    }

    if (!this.sound) {
      return;
    }

    await this.sound.playAsync();
  }

  async stop() {
    if (this.activeBackend === "web-midi") {
      await this.webMidi.stop();
      return;
    }

    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.stop();
      return;
    }

    if (!this.sound) {
      return;
    }

    await this.sound.stopAsync();
  }

  async seek(positionSec: number) {
    if (!Number.isFinite(positionSec)) {
      return;
    }
    if (this.activeBackend === "web-midi") {
      await this.webMidi.seek(positionSec);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.seek(positionSec);
      return;
    }
    if (!this.sound) {
      return;
    }
    await this.sound.setPositionAsync(Math.max(0, positionSec) * 1000);
  }

  async setTempo(rate: number) {
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setTempo(rate);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setTempo(rate);
    }
  }

  async setTimbre(timbre: MidiTimbre) {
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setTimbre(timbre);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setTimbre(timbre);
    }
  }

  async setDrumMode(drumMode: DrumMode) {
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setDrumMode(drumMode);
    }
  }

  async setOctaveShift(shift: number) {
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setOctaveShift(shift);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setOctaveShift(shift);
    }
  }

  async setLoopEnabled(enabled: boolean) {
    this.snapshot = { ...this.snapshot, loopEnabled: enabled };
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setLoopEnabled(enabled);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setLoopEnabled(enabled);
      return;
    }
    if (this.sound) {
      await this.sound.setIsLoopingAsync(enabled);
    }
    this.emit();
  }

  subscribe(listener: (snapshot: PlaybackSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot() {
    return this.snapshot;
  }
}

export const audioEngine = new AudioEngine();

import { AudioPlayer, AudioStatus, createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { Platform } from "react-native";

import { MidiHarmony } from "../../domain/midiHarmony";
import { MidiPitchGuideNote, toPitchGuideNotes } from "../../domain/midiPitchGuide";
import { isMidiUrl } from "./audioSource";
import { createNativeMidiEngine, NativeMidiEngine, NATIVE_MIDI_UNSUPPORTED_MESSAGE } from "./nativeMidiEngine";
import { buildMidiSchedule } from "./midiParser";
import { assertMidiResponseSize } from "./midiSafety";
import { ChordVoice, DEFAULT_CHORD_VOICE } from "../../domain/chordVoice";
import { DEFAULT_NATIVE_MIDI_TIMBRE } from "./nativeMidiVoices";
import { NowPlayingInfo } from "./nowPlayingInfo";
import { MidiTimbre, WebMidiEngine } from "./webMidiEngine";
import { isWebKit, watchPage } from "./webPage";
import { prepareWebPlaybackSession } from "./webPlaybackSession";
import { DEFAULT_DRUM_MODE, DrumMode } from "../../domain/midiPercussion";

/** How many downloaded songs the web player keeps in memory for seeking. */
const MAX_WEB_COPIES = 3;
/** How many songs' notes (for the pitch guide) are kept in memory. */
const MAX_CACHED_MIDI_NOTES = 8;
/** How long after a song swap a report that is past the start belongs to the previous song. */
const STALE_REPORT_WINDOW_MS = 1500;

type BackendType = "expo" | "web-midi" | "native-midi";

export type PlaybackSnapshot = {
  backend: BackendType;
  isPlaying: boolean;
  uri?: string;
  error?: string;
  positionSec: number;
  durationSec: number;
  midiNotes?: MidiPitchGuideNote[];
  /** The key and the chords of the melody in midiNotes. */
  midiHarmony?: MidiHarmony;
  tempoRate: number;
  timbre: MidiTimbre;
  octaveShift: number;
  loopEnabled: boolean;
  canSeek: boolean;
  canLoop: boolean;
  canControlTempo: boolean;
  canControlTimbre: boolean;
  canControlOctave: boolean;
  /** Drum part handling (the MIDI backends only). */
  drumMode: DrumMode;
  hasDrums: boolean;
  /** Play the estimated chords under the melody, on songs that have them. */
  chordsEnabled: boolean;
  /** What those chords are played with. */
  chordVoice: ChordVoice;
  canControlDrums: boolean;
};

/** What the 音程 panel draws of a song. */
type MidiGuide = { midiNotes: MidiPitchGuideNote[]; midiHarmony: MidiHarmony };

export class AudioEngine {
  private sound: AudioPlayer | null = null;
  private soundIsSeekableCopy = false;
  /**
   * On iPhone, a paused song whose page was out of sight may not sound again: iOS can take the
   * player's file and its way to the speaker. The next "play" then goes on with a new player.
   */
  private webSoundSuspect = false;
  /** Where a new web player is to start: asked for again once its file is read (see startAt). */
  private webStartSec: number | null = null;
  private webCopies = new Map<string, Promise<string | null>>();
  private snapshot: PlaybackSnapshot = {
    backend: "expo",
    isPlaying: false,
    positionSec: 0,
    durationSec: 0,
    midiNotes: undefined,
    midiHarmony: undefined,
    tempoRate: 1,
    timbre: Platform.OS === "web" ? "triangle" : DEFAULT_NATIVE_MIDI_TIMBRE,
    octaveShift: 0,
    loopEnabled: false,
    canSeek: true,
    canLoop: true,
    canControlTempo: false,
    canControlTimbre: false,
    canControlOctave: false,
    drumMode: DEFAULT_DRUM_MODE,
    hasDrums: false,
    chordsEnabled: false,
    chordVoice: DEFAULT_CHORD_VOICE,
    canControlDrums: false,
  };
  private listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  private positionListeners = new Set<(positionSec: number) => void>();
  private webMidi: WebMidiEngine;
  private nativeMidi: NativeMidiEngine;
  private activeBackend: BackendType = "expo";
  private midiNotesCache = new Map<string, MidiGuide>();
  private playRequestId = 0;
  private nowPlaying: NowPlayingInfo | undefined;
  /** The player whose song is shown on the lock screen and in the notification. */
  private lockScreenSound: AudioPlayer | null = null;
  /** When the reused player last got a new song (ms), to drop the old song's late reports. */
  private replacedAt = 0;

  constructor({
    webMidi = new WebMidiEngine(),
    nativeMidi = createNativeMidiEngine(),
  }: {
    webMidi?: WebMidiEngine;
    nativeMidi?: NativeMidiEngine;
  } = {}) {
    this.webMidi = webMidi;
    this.nativeMidi = nativeMidi;

    if (Platform.OS === "web") {
      watchPage(
        () => undefined,
        () => {
          this.webSoundSuspect = this.sound !== null && isWebKit();
        },
      );
    }

    // the pitch guide hears every frame of the MIDI players; everything else a few times a second
    this.webMidi.subscribePosition?.((positionSec) => {
      if (this.activeBackend === "web-midi") {
        this.emitPosition(positionSec);
      }
    });
    this.nativeMidi.subscribePosition?.((positionSec) => {
      if (this.activeBackend === "native-midi") {
        this.emitPosition(positionSec);
      }
    });

    this.webMidi.subscribe((snapshot) => {
      if (this.activeBackend !== "web-midi") {
        return;
      }
      this.snapshot = {
        ...this.snapshot,
        backend: "web-midi",
        drumMode: snapshot.drumMode,
        hasDrums: snapshot.hasDrums,
        chordsEnabled: snapshot.chordsEnabled,
        chordVoice: snapshot.chordVoice,
        canControlDrums: true,
        isPlaying: snapshot.isPlaying,
        uri: snapshot.uri,
        error: snapshot.error,
        positionSec: snapshot.positionSec,
        durationSec: snapshot.durationSec,
        midiNotes: snapshot.midiNotes,
        midiHarmony: snapshot.midiHarmony,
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
        drumMode: snapshot.drumMode,
        hasDrums: snapshot.hasDrums,
        chordsEnabled: snapshot.chordsEnabled,
        chordVoice: snapshot.chordVoice,
        canControlDrums: true,
        isPlaying: snapshot.isPlaying,
        uri: snapshot.uri,
        error: snapshot.error,
        positionSec: snapshot.positionSec,
        durationSec: snapshot.durationSec,
        midiNotes: snapshot.midiNotes,
        midiHarmony: snapshot.midiHarmony,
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
    this.emitPosition(this.snapshot.positionSec);
  }

  private emitPosition(positionSec: number) {
    for (const listener of this.positionListeners) {
      listener(positionSec);
    }
  }

  private isCurrentRequest(requestId: number) {
    return requestId === this.playRequestId;
  }

  private rememberMidiNotes(uri: string, notes: MidiGuide) {
    this.midiNotesCache.delete(uri);
    this.midiNotesCache.set(uri, notes);
    while (this.midiNotesCache.size > MAX_CACHED_MIDI_NOTES) {
      // a Map keeps the order things were put in: the first is the one used longest ago
      this.midiNotesCache.delete(this.midiNotesCache.keys().next().value as string);
    }
  }

  private onStatusUpdate = (status: AudioStatus) => {
    if (this.activeBackend !== "expo") {
      return;
    }
    // The player is reused for the next song, and a report sent just before the swap still
    // describes the previous song. Read as the new song, "stopped at the end" would skip it.
    if (
      this.replacedAt > 0 &&
      Date.now() - this.replacedAt < STALE_REPORT_WINDOW_MS &&
      typeof status.currentTime === "number" &&
      status.currentTime > 1
    ) {
      return;
    }
    // A failed load (offline, missing file) arrives as a status holding only `error`,
    // without isLoaded; without this the player kept showing "playing" in silence.
    if (status.error) {
      this.snapshot = { ...this.snapshot, backend: "expo", isPlaying: false, error: status.error };
      this.emit();
      return;
    }
    if (!status.isLoaded) {
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      backend: "expo",
      isPlaying: status.playing,
      positionSec: status.currentTime,
      durationSec: status.duration || 0,
      midiNotes: isMidiUrl(this.snapshot.uri ?? "") ? this.snapshot.midiNotes : undefined,
      midiHarmony: isMidiUrl(this.snapshot.uri ?? "") ? this.snapshot.midiHarmony : undefined,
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
    await setAudioModeAsync({
      allowsRecording: false,
      // keep playing with the screen off or another app in front, like a music app
      shouldPlayInBackground: true,
      playsInSilentMode: true,
      // the lock screen controls need the app to hold the audio on its own (not mixed)
      interruptionMode: "doNotMix",
      interruptionModeAndroid: "doNotMix",
      shouldRouteThroughEarpiece: false,
    });
  }

  /**
   * Song name and play/pause on the lock screen and in the notification. On Android this is
   * also what keeps the sound going in the background (without it, it stops after a few
   * minutes). In the browser it fills in the media controls of the system.
   */
  private showOnLockScreen(sound: AudioPlayer) {
    const info = this.nowPlaying;
    if (!info || typeof sound.setActiveForLockScreen !== "function") {
      return;
    }
    const metadata = { title: info.title, artist: info.artist, albumTitle: "恵迪寮 寮歌" };
    try {
      if (this.lockScreenSound === sound && typeof sound.updateLockScreenMetadata === "function") {
        // same player, next song: only the name changes, the notification stays up
        sound.updateLockScreenMetadata(metadata);
        return;
      }
      sound.setActiveForLockScreen(true, metadata, { showSeekForward: false, showSeekBackward: false });
      this.lockScreenSound = sound;
    } catch {
      // the song still plays; only the lock screen lacks it
    }
  }

  private createSound(uri: string) {
    // keepAudioSessionActive (iPhone only): the audio session stays open between two songs, so
    // the next song can still start with the screen off. Not on Android, where it would keep
    // the audio focus after a pause, so the app the user listened to before would not resume.
    const sound = createAudioPlayer(
      { uri },
      { updateInterval: 250, keepAudioSessionActive: Platform.OS === "ios" }
    );
    sound.loop = this.snapshot.loopEnabled;
    sound.addListener("playbackStatusUpdate", this.onStatusUpdate);
    return sound;
  }

  /**
   * The content host ignores HTTP Range requests, so a browser cannot jump
   * inside a streamed mp3. On web we download the whole file in the
   * background and, on the first seek, switch to that in-memory copy.
   */
  private prefetchSeekableWebCopy(uri: string) {
    if (Platform.OS !== "web" || isMidiUrl(uri) || this.webCopies.has(uri)) {
      return;
    }
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      return;
    }
    const pending = fetch(uri)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`download failed: ${response.status}`);
        }
        return response.blob();
      })
      .then((blob) => URL.createObjectURL(blob))
      .catch(() => {
        this.webCopies.delete(uri);
        return null;
      });
    this.webCopies.set(uri, pending);
    while (this.webCopies.size > MAX_WEB_COPIES) {
      const oldest = this.webCopies.keys().next().value as string;
      const stale = this.webCopies.get(oldest);
      this.webCopies.delete(oldest);
      void stale?.then((url) => url && URL.revokeObjectURL(url));
    }
  }

  private async swapToSeekableWebSource(positionSec: number) {
    const uri = this.snapshot.uri;
    if (Platform.OS !== "web" || !this.sound || this.soundIsSeekableCopy || !uri) {
      return false;
    }
    const current = this.sound;
    const copyUrl = await this.webCopies.get(uri);
    if (!copyUrl || this.sound !== current) {
      return false;
    }
    await this.replaceWebSound(current, copyUrl, positionSec, current.playing);
    return true;
  }

  private async replaceWebSound(current: AudioPlayer, copyUrl: string, positionSec: number, play: boolean) {
    const next = this.createSound(copyUrl);
    this.sound = next;
    this.soundIsSeekableCopy = true;
    this.webSoundSuspect = false;
    current.remove();
    this.showOnLockScreen(next);
    await this.startAt(next, positionSec);
    if (play) {
      next.play();
    }
  }

  /** Safari forgets a place asked for before it has read the file, and would play from the start. */
  private async startAt(sound: AudioPlayer, positionSec: number) {
    this.webStartSec = positionSec;
    const subscription = sound.addListener("playbackStatusUpdate", () => {
      if (!sound.isLoaded) {
        return;
      }
      subscription.remove();
      const startSec = this.webStartSec;
      if (this.sound === sound && startSec !== null) {
        this.webStartSec = null;
        if (Math.abs(sound.currentTime - startSec) > 0.5) {
          void sound.seekTo(startSec);
        }
      }
    });
    await sound.seekTo(positionSec);
  }

  /** Plays on with a new player where the old one may be broken (see webSoundSuspect). */
  private async resumeWithNewWebSound() {
    const uri = this.snapshot.uri;
    const current = this.sound;
    if (!this.webSoundSuspect || !current || !uri || current.playing) {
      return false;
    }
    // Only with the copy at hand: a streamed song could not start in the middle, and a player
    // may start only right after the tap, not when a download has finished.
    const copyUrl = await Promise.race([this.webCopies.get(uri), Promise.resolve(null)]);
    if (!copyUrl || this.sound !== current) {
      return false;
    }
    await this.replaceWebSound(current, copyUrl, this.webStartSec ?? current.currentTime, true);
    return true;
  }

  private async stopExpoSound() {
    if (!this.sound) {
      return;
    }
    const sound = this.sound;
    this.sound = null;
    if (this.lockScreenSound === sound) {
      this.lockScreenSound = null;
    }
    try {
      sound.pause();
      sound.clearLockScreenControls?.();
    } catch {
      // ignore stop errors when unloading
    }
    sound.remove();
  }

  private async readMidiNotes(uri: string, year?: number): Promise<MidiGuide> {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    assertMidiResponseSize(response);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const schedule = buildMidiSchedule(bytes, year);
    return { midiNotes: toPitchGuideNotes(schedule.notes), midiHarmony: schedule.harmony };
  }

  private async loadMidiNotesForPlayback(uri: string, requestId: number, backend: BackendType, year?: number) {
    if (!isMidiUrl(uri)) {
      return;
    }

    const cached = this.midiNotesCache.get(uri);
    if (cached) {
      this.rememberMidiNotes(uri, cached);
      if (
        this.activeBackend === backend &&
        this.playRequestId === requestId &&
        this.snapshot.uri === uri &&
        !this.snapshot.midiNotes
      ) {
        this.snapshot = { ...this.snapshot, ...cached };
        this.emit();
      }
      return;
    }

    try {
      const guide = await this.readMidiNotes(uri, year);
      this.rememberMidiNotes(uri, guide);
      if (this.activeBackend === backend && this.playRequestId === requestId && this.snapshot.uri === uri) {
        this.snapshot = { ...this.snapshot, ...guide };
        this.emit();
      }
    } catch {
      // note parsing errors should not break playback.
    }
  }

  private async useWebMidiIfNeeded(uri: string, requestId: number, info?: NowPlayingInfo) {
    const shouldUseWebMidi = Platform.OS === "web" && isMidiUrl(uri);
    if (!shouldUseWebMidi) {
      return false;
    }

    this.activeBackend = "web-midi";
    await this.stopExpoSound();
    await this.nativeMidi.unload();
    if (!this.isCurrentRequest(requestId)) {
      // a newer choice (another song, or the sung track) is already on its way
      return true;
    }
    await this.webMidi.setLoopEnabled(this.snapshot.loopEnabled);
    await this.webMidi.setTempo(this.snapshot.tempoRate);
    await this.webMidi.setTimbre(this.snapshot.timbre);
    await this.webMidi.setOctaveShift(this.snapshot.octaveShift);
    await this.webMidi.setChordVoice(this.snapshot.chordVoice);
    await this.webMidi.setChordsEnabled(this.snapshot.chordsEnabled);
    if (!this.isCurrentRequest(requestId)) {
      return true;
    }
    await this.webMidi.play(uri, info?.year);
    if (this.isCurrentRequest(requestId)) {
      void this.loadMidiNotesForPlayback(uri, requestId, "web-midi", info?.year);
    }
    return true;
  }

  private async useNativeMidiIfNeeded(uri: string, requestId: number, info?: NowPlayingInfo) {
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
    if (!this.isCurrentRequest(requestId)) {
      return true;
    }
    await this.nativeMidi.setLoopEnabled(this.snapshot.loopEnabled);
    await this.nativeMidi.setTempo(this.snapshot.tempoRate);
    await this.nativeMidi.setTimbre(this.snapshot.timbre);
    await this.nativeMidi.setOctaveShift(this.snapshot.octaveShift);
    await this.nativeMidi.setChordVoice(this.snapshot.chordVoice);
    await this.nativeMidi.setChordsEnabled(this.snapshot.chordsEnabled);
    await this.nativeMidi.setDrumMode(this.snapshot.drumMode);
    if (!this.isCurrentRequest(requestId)) {
      return true;
    }
    // the native engine reads the file itself and reports the notes for the pitch guide
    await this.nativeMidi.play(uri, info);
    return true;
  }

  /** Whether this device plays a piano (MIDI) part at all (not on iPhone and in Expo Go). */
  canPlayMidi() {
    return Platform.OS === "web" || this.nativeMidi.isSupported();
  }

  /** `info`: the song's name for the lock screen and the playback notification. */
  async play(uri: string, info?: NowPlayingInfo) {
    // Every await below may let a newer choice in (another song, 歌⇔ピアノ tapped quickly);
    // from then on this one must not start anything, so that only the last choice sounds.
    const requestId = ++this.playRequestId;
    this.nowPlaying = info;
    await prepareWebPlaybackSession();
    if (!this.isCurrentRequest(requestId)) {
      return;
    }

    try {
      if (await this.useWebMidiIfNeeded(uri, requestId, info)) {
        return;
      }
      if (await this.useNativeMidiIfNeeded(uri, requestId, info)) {
        return;
      }
    } catch (error) {
      if (!this.isCurrentRequest(requestId)) {
        return;
      }
      // e.g. no piano engine on this device: say so instead of failing silently
      this.snapshot = {
        ...this.snapshot,
        isPlaying: false,
        uri,
        error: error instanceof Error ? error.message : "playback failed",
      };
      this.emit();
      throw error;
    }

    await this.ensureAudioMode();
    if (!this.isCurrentRequest(requestId)) {
      return;
    }

    try {
      this.activeBackend = "expo";
      await this.webMidi.stop();
      // the piano lets go of its song and synthesizer, not only pauses
      await this.nativeMidi.unload();
      if (!this.isCurrentRequest(requestId)) {
        return;
      }

      // On the phone the player of the previous song is kept and only its file is swapped.
      // Removing it took down the notification that lets Android play in the background, and
      // the next song, started with the screen off, could not bring it back (Android allows a
      // background app to keep that notification, not to start a new one).
      const reused = Platform.OS !== "web" && this.sound ? this.sound : null;
      let sound: AudioPlayer;
      if (reused) {
        sound = reused;
        sound.loop = this.snapshot.loopEnabled;
        this.replacedAt = Date.now();
        if (Platform.OS === "ios") {
          // replacing a playing item makes iOS start the new one by itself once it has loaded,
          // even if the user pauses in between; pausing first leaves only our own play() below
          sound.pause();
        }
        sound.replace({ uri });
      } else {
        await this.stopExpoSound();
        sound = this.createSound(uri);
      }
      sound.play();
      this.sound = sound;
      this.soundIsSeekableCopy = false;
      this.webSoundSuspect = false;
      this.webStartSec = null;
      this.showOnLockScreen(sound);
      this.prefetchSeekableWebCopy(uri);
      this.snapshot = {
        ...this.snapshot,
        backend: "expo",
        isPlaying: true,
        uri,
        error: undefined,
        positionSec: 0,
        durationSec: 0,
        midiNotes: undefined,
        midiHarmony: undefined,
        ...(isMidiUrl(uri) ? this.midiNotesCache.get(uri) : undefined),
        canSeek: true,
        canLoop: true,
        canControlTempo: false,
        canControlTimbre: false,
        canControlOctave: false,
      };
      this.emit();
      void this.loadMidiNotesForPlayback(uri, requestId, "expo", info?.year);
    } catch (error) {
      this.snapshot = {
        ...this.snapshot,
        backend: "expo",
        isPlaying: false,
        midiNotes: undefined,
        midiHarmony: undefined,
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

    this.sound.pause();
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

    if (!this.sound || (await this.resumeWithNewWebSound())) {
      return;
    }

    this.sound?.play();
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

    this.sound.pause();
    await this.sound.seekTo(0);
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
    const target = Math.max(0, positionSec);
    if (await this.swapToSeekableWebSource(target)) {
      return;
    }
    if (this.webStartSec !== null) {
      this.webStartSec = target;
    }
    await this.sound.seekTo(target);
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
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setDrumMode(drumMode);
    }
  }

  async setChordsEnabled(enabled: boolean) {
    this.snapshot = { ...this.snapshot, chordsEnabled: enabled };
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setChordsEnabled(enabled);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setChordsEnabled(enabled);
    }
  }

  async setChordVoice(voice: ChordVoice) {
    this.snapshot = { ...this.snapshot, chordVoice: voice };
    if (this.activeBackend === "web-midi") {
      await this.webMidi.setChordVoice(voice);
      return;
    }
    if (this.activeBackend === "native-midi") {
      await this.nativeMidi.setChordVoice(voice);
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
      this.sound.loop = enabled;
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

  /**
   * The position at every frame of a MIDI song, for the pitch guide. subscribe() hears it only a
   * few times a second, so that the whole player is not redrawn at every frame.
   */
  subscribePosition = (listener: (positionSec: number) => void) => {
    this.positionListeners.add(listener);
    listener(this.snapshot.positionSec);
    return () => {
      this.positionListeners.delete(listener);
    };
  };

  getSnapshot() {
    return this.snapshot;
  }
}

export const audioEngine = new AudioEngine();

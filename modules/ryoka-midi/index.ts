import { requireOptionalNativeModule } from "expo";

/** Times are real milliseconds of the loaded file (tempo is already baked into it). */
export type RyokaMidiStatus = {
  isLoaded: boolean;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  /** The file played to its end (never set while looping). */
  ended: boolean;
  error?: string | null;
};

export type RyokaMidiLoadOptions = {
  /** A complete Standard MIDI File, base64 encoded. */
  midiBase64: string;
  positionMs: number;
  loop: boolean;
  autoPlay: boolean;
};

export type RyokaMidiNativeModule = {
  load(options: RyokaMidiLoadOptions): Promise<RyokaMidiStatus>;
  pause(): Promise<RyokaMidiStatus>;
  resume(): Promise<RyokaMidiStatus>;
  /** Pause and rewind; the file stays loaded. */
  stop(): Promise<RyokaMidiStatus>;
  seek(positionMs: number): Promise<RyokaMidiStatus>;
  setLoop(loop: boolean): Promise<RyokaMidiStatus>;
  unload(): Promise<RyokaMidiStatus>;
  getStatus(): Promise<RyokaMidiStatus>;
  /** The song's name for the notification and the lock screen while the piano plays. */
  setNowPlaying(title: string, artist: string): Promise<void>;
  /** "onStatus" fires when playback ends, fails, or is paused/resumed by the system. */
  addListener(eventName: "onStatus", listener: (status: RyokaMidiStatus) => void): { remove(): void };
};

/** Present only in Android builds of the app (not in Expo Go, not on iOS or the web). */
export default requireOptionalNativeModule<RyokaMidiNativeModule>("RyokaMidi");

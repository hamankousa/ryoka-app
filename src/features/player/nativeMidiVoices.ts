import type { ChordVoice } from "../../domain/chordVoice";
import type { MidiTimbre } from "./webMidiEngine";

/**
 * Android plays MIDI through the device's built-in synth, which has instruments rather than
 * plain waveforms. Each voice of the browser player gets a General MIDI instrument there,
 * and the player screen shows that instrument's name.
 */
export const NATIVE_MIDI_VOICES: Record<MidiTimbre, { program: number; label: string }> = {
  piano: { program: 0, label: "ピアノ" }, // Acoustic Grand Piano
  triangle: { program: 73, label: "フルート" }, // Flute
  sine: { program: 79, label: "オカリナ" }, // Ocarina
  square: { program: 80, label: "シンセ（矩形波）" }, // Lead 1 (square)
  sawtooth: { program: 81, label: "シンセ（ノコギリ波）" }, // Lead 2 (sawtooth)
};

/** The voice a song starts with. The web player starts with its own soft waveform instead. */
export const DEFAULT_NATIVE_MIDI_TIMBRE: MidiTimbre = "piano";

/** The General MIDI instrument of the chords; "melody" takes the one of the melody. */
export const NATIVE_CHORD_PROGRAMS: Record<Exclude<ChordVoice, "melody">, number> = {
  guitar: 25, // Acoustic Guitar (steel)
  piano: 0, // Acoustic Grand Piano
  organ: 20, // Reed Organ
};

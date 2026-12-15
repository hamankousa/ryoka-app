/**
 * Percussion in the song MIDI files.
 *
 * Analysis of all 175 files (2026-12-16): 16 songs carry a General MIDI percussion part
 * on channel 10 (index 9), and every one of its notes is key 36 = "Bass Drum 1".
 * No other note is below 51, so "the very low notes" are exactly that drum part.
 * Played as a pitched tone it sounds like a muddy low C; here it can become a drum hit.
 */
export const PERCUSSION_CHANNEL = 9;
/** Safety net for files without channel 10: anything this low is not part of a sung melody. */
export const PERCUSSION_LOW_NOTE_LIMIT = 40;

export const DRUM_MODES = ["taiko", "original", "off"] as const;
export type DrumMode = (typeof DRUM_MODES)[number];
export const DEFAULT_DRUM_MODE: DrumMode = "taiko";

export const DRUM_MODE_LABELS: Record<DrumMode, string> = {
  taiko: "太鼓の音",
  original: "低い音のまま",
  off: "鳴らさない",
};

export function isPercussionNote(note: { channel?: number; noteNumber: number }) {
  return note.channel === PERCUSSION_CHANNEL || note.noteNumber < PERCUSSION_LOW_NOTE_LIMIT;
}

/** Notes for the singing guide: the drum part is not something to sing. */
export function melodyNotesOnly<T extends { channel?: number; noteNumber: number }>(notes: T[]) {
  return notes.filter((note) => !isPercussionNote(note));
}

export function hasPercussion(notes: Array<{ channel?: number; noteNumber: number }>) {
  return notes.some(isPercussionNote);
}

export type TaikoVoice = {
  /** Drum body: a sine whose pitch falls quickly, like a struck skin. */
  bodyStartHz: number;
  bodyEndHz: number;
  bodySweepSec: number;
  bodyDecaySec: number;
  bodyPeak: number;
  /** Attack: a short band-passed noise burst (the stick hitting the skin). */
  noiseHz: number;
  noiseDecaySec: number;
  noisePeak: number;
};

/** Synth recipe for one hit of a Japanese-style big drum, louder with velocity. */
export function taikoVoice(velocity: number): TaikoVoice {
  const strength = Math.min(1, Math.max(0.1, velocity / 127));
  return {
    bodyStartHz: 130,
    bodyEndHz: 58,
    bodySweepSec: 0.16,
    bodyDecaySec: 0.55,
    bodyPeak: 0.55 * strength,
    noiseHz: 380,
    noiseDecaySec: 0.07,
    noisePeak: 0.22 * strength,
  };
}

/** What the chords under the melody are played with, and how a guitar plays them. */
import { AccompanimentNote, HarmonyChord, STRIKE_GAP_BEATS, accompany } from "./midiHarmony";

export const CHORD_VOICES = ["melody", "guitar", "piano", "organ"] as const;
export type ChordVoice = (typeof CHORD_VOICES)[number];
export const DEFAULT_CHORD_VOICE: ChordVoice = "melody";
export const CHORD_VOICE_LABELS: Record<ChordVoice, string> = {
  melody: "旋律と同じ音",
  guitar: "アコギ",
  piano: "ピアノ",
  organ: "オルガン",
};

/** The open strings, lowest first: E A D G B E. */
const STRINGS = [40, 45, 50, 55, 59, 64];
/** -1: the string is not played. */
type Frets = number[];

/** The shapes with open strings that everyone learns first, by root (C = 0) and quality. */
const OPEN_SHAPES: Record<string, Frets> = {
  "0": [-1, 3, 2, 0, 1, 0],
  "2": [-1, -1, 0, 2, 3, 2],
  "4": [0, 2, 2, 1, 0, 0],
  "7": [3, 2, 0, 0, 0, 3],
  "9": [-1, 0, 2, 2, 2, 0],
  "2m": [-1, -1, 0, 2, 3, 1],
  "4m": [0, 2, 2, 0, 0, 0],
  "9m": [-1, 0, 2, 2, 1, 0],
  "0:7": [-1, 3, 2, 3, 1, 0],
  "2:7": [-1, -1, 0, 2, 1, 2],
  "4:7": [0, 2, 0, 1, 0, 0],
  "7:7": [3, 2, 0, 0, 0, 1],
  "9:7": [-1, 0, 2, 0, 2, 0],
  "11:7": [-1, 2, 1, 2, 0, 2],
};
/** Barre chords: the shapes of E and of A, moved up the neck. */
const E_SHAPES: Record<string, Frets> = { "": [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], "7": [0, 2, 0, 1, 0, 0] };
const A_SHAPES: Record<string, Frets> = { "": [-1, 0, 2, 2, 2, 0], m: [-1, 0, 2, 2, 1, 0], "7": [-1, 0, 2, 0, 2, 0] };

function fretsOf(root: number, quality: string): Frets | undefined {
  const open = OPEN_SHAPES[quality === "7" ? `${root}:7` : `${root}${quality}`];
  if (open || !E_SHAPES[quality]) {
    return open;
  }
  const onE = (root - 4 + 12) % 12;
  const onA = (root - 9 + 12) % 12;
  const [shape, barre] = onE < onA ? [E_SHAPES[quality], onE] : [A_SHAPES[quality], onA];
  return shape.map((fret) => (fret < 0 ? fret : fret + barre));
}

/** The notes of a chord as a guitarist holds it, lowest first. Empty for a chord without a shape here. */
export function guitarShape(root: number, quality: string): number[] {
  return (fretsOf(root, quality) ?? []).flatMap((fret, string) => (fret < 0 ? [] : [STRINGS[string] + fret]));
}

/** From one string to the next, in quarter notes: a downstroke at the pace of the song. */
const STRING_GAP_BEATS = 0.03;
/** The lowest string carries the chord, the others lie under the melody. */
const BASS_STRING_VELOCITY = 52;
const STRING_VELOCITY = 42;

/** The chords as strummed: struck where `accompany` strikes them, string after string. */
export function strum(chords: HarmonyChord[]): ReturnType<typeof accompany> {
  return chords.flatMap((chord) => {
    const shape = guitarShape(chord.root, chord.quality);
    if (shape.length === 0) {
      return accompany([chord]);
    }
    const strikes = chord.strikes ?? [chord.start];
    return strikes.flatMap((strike, index) => {
      const until = (strikes[index + 1] ?? chord.end) - STRIKE_GAP_BEATS;
      return shape.map((noteNumber, string): Omit<AccompanimentNote, "startSec" | "endSec"> => {
        const startBeat = strike + string * STRING_GAP_BEATS;
        return {
          noteNumber,
          velocity: string === 0 ? BASS_STRING_VELOCITY : STRING_VELOCITY,
          startBeat,
          endBeat: Math.max(startBeat + STRIKE_GAP_BEATS, until),
        };
      });
    });
  });
}

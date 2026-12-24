/**
 * The key and the chords of a song. A few songs have chords in their score; those are named as
 * written. For the others the chords are worked out from the melody: a guess, marked as one.
 */
import { letterName } from "./noteNames";
import { FIRST_MINOR_YEAR, noteLeaning } from "./songPeriod";

export type MidiChord = { name: string; startSec: number; endSec: number };

/** A note that plays the chords under the melody. In quarter notes for a file, in seconds for a clock. */
export type AccompanimentNote = {
  noteNumber: number;
  velocity: number;
  startBeat: number;
  endBeat: number;
  startSec: number;
  endSec: number;
};

export type MidiHarmony = {
  /** Sharps (positive) or flats (negative) of the key signature: how notes are spelled. */
  fifths: number;
  chords: MidiChord[];
  /** The chords were worked out from the melody, not read from the score. */
  estimated: boolean;
  /** The estimated chords as notes. Empty when the score has its own: those sound already. */
  accompaniment: AccompanimentNote[];
  /** The same chords as a guitar plays them (see chordVoice.ts). */
  strummed: AccompanimentNote[];
};

/** Times in quarter notes from the start of the file. */
export type HarmonyNote = { noteNumber: number; start: number; end: number };
export type HarmonyMeter = { at: number; numerator: number; denominator: number };
/** A key signature and where it comes in: sharps (positive) or flats (negative). */
export type HarmonySignature = { at: number; fifths: number };
export type HarmonyKey = { fifths: number; minor: boolean; tonic: number };
export type HarmonyChord = {
  root: number;
  quality: string;
  start: number;
  end: number;
  /** Where the chord is struck: where it comes in, and at every bar line it lasts over. */
  strikes?: number[];
};

const pc = (noteNumber: number) => ((Math.round(noteNumber) % 12) + 12) % 12;

/** Intervals above the root, and how the chord is written after its root's letter. */
const QUALITIES: Array<[string, number[]]> = [
  ["", [0, 4, 7]],
  ["m", [0, 3, 7]],
  ["7", [0, 4, 7, 10]],
  ["m7", [0, 3, 7, 10]],
  ["M7", [0, 4, 7, 11]],
  ["mM7", [0, 3, 7, 11]],
  ["6", [0, 4, 7, 9]],
  ["m6", [0, 3, 7, 9]],
  ["dim", [0, 3, 6]],
  ["dim7", [0, 3, 6, 9]],
  ["m7♭5", [0, 3, 6, 10]],
  ["aug", [0, 4, 8]],
  ["sus4", [0, 5, 7]],
  ["7sus4", [0, 5, 7, 10]],
  ["sus2", [0, 2, 7]],
  ["add9", [0, 2, 4, 7]],
  ["m(add9)", [0, 2, 3, 7]],
];

/** Names a chord by its notes. The lowest note is tried as the root first. */
export function recognizeChord(noteNumbers: number[]): { root: number; quality: string } | null {
  const sorted = [...noteNumbers].sort((a, b) => a - b);
  const classes = new Set(sorted.map(pc));
  if (classes.size < 3) {
    return null;
  }
  for (const root of new Set(sorted.map(pc))) {
    const intervals = new Set([...classes].map((value) => (value - root + 12) % 12));
    const found = QUALITIES.find(
      ([, wanted]) => wanted.length === intervals.size && wanted.every((interval) => intervals.has(interval)),
    );
    if (found) {
      return { root, quality: found[0] };
    }
  }
  return null;
}

/** The chords an accompaniment plays: notes that start together, three pitches or more. */
export function readChords(accompaniment: HarmonyNote[]): HarmonyChord[] {
  const byStart = new Map<number, HarmonyNote[]>();
  for (const note of accompaniment) {
    byStart.set(note.start, [...(byStart.get(note.start) ?? []), note]);
  }
  const chords: HarmonyChord[] = [];
  for (const [start, notes] of [...byStart].sort((a, b) => a[0] - b[0])) {
    const chord = recognizeChord(notes.map((note) => note.noteNumber));
    if (chord) {
      chords.push({ ...chord, start, end: Math.max(...notes.map((note) => note.end)) });
    }
  }
  return mergeChords(chords);
}

function mergeChords(chords: HarmonyChord[]) {
  const merged: HarmonyChord[] = [];
  for (const chord of chords) {
    const last = merged[merged.length - 1];
    if (last && last.root === chord.root && last.quality === chord.quality && chord.start - last.end < 0.01) {
      last.end = chord.end;
      last.strikes?.push(...(chord.strikes ?? []));
    } else {
      // the first slot of a chord is struck wherever it comes in, also in the middle of a bar
      merged.push(chord.strikes ? { ...chord, strikes: [chord.start] } : { ...chord });
    }
  }
  return merged;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];

/**
 * The key: its signature from the file, or (when there is none) the seven notes that hold most
 * of the melody. Major or minor is told by where the melody ends: on the relative minor's
 * tonic or not, helped by which of the two triads the melody dwells on.
 */
export function findKey(melody: HarmonyNote[], signature?: number): HarmonyKey {
  const weight = new Array<number>(12).fill(0);
  for (const note of melody) {
    weight[pc(note.noteNumber)] += Math.min(note.end - note.start, 4);
  }
  let fifths = signature ?? 0;
  if (signature === undefined) {
    let best = -1;
    for (const candidate of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) {
      const tonic = pc(candidate * 7);
      const held =
        MAJOR_SCALE.reduce((sum, step) => sum + weight[(tonic + step) % 12], 0) +
        // two scales can hold the same notes: prefer the one whose main notes are used most
        0.2 * (weight[tonic] + weight[(tonic + 7) % 12] + weight[(tonic + 4) % 12]);
      if (held > best + 1e-9) {
        best = held;
        fifths = candidate;
      }
    }
  }
  const major = pc(fifths * 7);
  const minor = (major + 9) % 12;
  const last = melody.length > 0 ? pc(melody[melody.length - 1].noteNumber) : major;
  const total = weight.reduce((sum, value) => sum + value, 0) || 1;
  let lean = (weight[major] + weight[(major + 7) % 12] - weight[minor] - weight[(minor + 7) % 12]) / total;
  lean += last === major ? 1 : last === minor ? -1 : 0;
  // the raised seventh of the minor key does not occur in the major one
  lean -= (2 * weight[(minor + 11) % 12]) / total;
  return lean >= 0 ? { fifths, minor: false, tonic: major } : { fifths, minor: true, tonic: minor };
}

type Candidate = {
  root: number;
  quality: string;
  tones: number[];
  prior: number;
  role: "T" | "S" | "D";
  /** A chord borrowed from another key: it makes sense only when it moves on to this root. */
  leadsTo?: number;
};

/** The chords a tune of this kind is accompanied with, and how readily each is chosen. */
function candidatesOf(key: HarmonyKey): Candidate[] {
  const chord = (step: number, quality: string, prior: number, role: Candidate["role"]): Candidate => {
    const root = (key.tonic + step) % 12;
    const intervals = QUALITIES.find(([name]) => name === quality)![1];
    return { root, quality, tones: intervals.map((interval) => (root + interval) % 12), prior, role };
  };
  return key.minor
    ? [
        chord(0, "m", 0.3, "T"),
        chord(5, "m", 0, "S"),
        chord(7, "7", 0, "D"),
        chord(7, "m", -0.35, "D"),
        chord(8, "", -0.3, "S"),
        chord(3, "", -0.3, "T"),
        chord(10, "", -0.4, "D"),
      ]
    : [
        chord(0, "", 0.3, "T"),
        chord(5, "", 0, "S"),
        chord(7, "", 0, "D"),
        chord(7, "7", -0.12, "D"),
        chord(9, "m", -0.2, "T"),
        chord(2, "m", -0.25, "S"),
        chord(4, "m", -0.35, "T"),
      ];
}

/** How much a note that a period leaves out counts against the chords that hold it. */
const PERIOD_WEIGHT = 0.25;

/** Minor chords in a major song, before there was any song in minor. */
const BEFORE_MINOR = -0.3;

/** Notes outside the key, by steps above the tonic, and the chord each one asks for: its third. */
const BORROWED = {
  major: [
    { note: 6, step: 2, role: "S" }, // fa♯: D7 to G
    { note: 8, step: 4, role: "D" }, // so♯: E7 to Am
    { note: 1, step: 9, role: "D" }, // do♯: A7 to Dm
  ],
  minor: [
    { note: 6, step: 2, role: "S" }, // in A minor, re♯: B7 to E
    { note: 4, step: 0, role: "D" }, // do♯: A7 to Dm
  ],
} as const;

/**
 * The same chords, weighed for a song of that year: a chord with notes that the period (and the
 * song) leaves out is chosen less readily, one with notes it uses more readily. The triads on the
 * tonic and on the fifth are the frame of the songs of every period (a line stops on the fifth, the
 * next one comes home), so they keep their weight. When the tune
 * itself leaves the key, the chord that holds such a note joins the choice.
 */
function candidatesOfYear(key: HarmonyKey, melody: HarmonyNote[], year: number): Candidate[] {
  const held = new Array<number>(12).fill(0);
  let total = 0;
  for (const note of melody) {
    held[pc(note.noteNumber - key.tonic)] += note.end - note.start;
    total += note.end - note.start;
  }
  const own = candidatesOf(key).map((candidate) => ({
    ...candidate,
    prior: candidate.tones.reduce((prior, tone) => {
      const step = pc(tone - key.tonic);
      if (step === 11 && candidate.role === "D") {
        return prior;
      }
      return prior + PERIOD_WEIGHT * noteLeaning(year, key.minor, step, (100 * held[step]) / Math.max(1e-6, total));
    }, candidate.prior + (year < FIRST_MINOR_YEAR && !key.minor && candidate.quality === "m" ? BEFORE_MINOR : 0)),
  }));
  const borrowed = BORROWED[key.minor ? "minor" : "major"]
    .filter(({ note }) => held[note] > 0)
    .map(({ step, role }): Candidate => {
      const root = pc(key.tonic + step);
      return { root, quality: "7", tones: [0, 4, 7, 10].map((interval) => pc(root + interval)), prior: -0.3, role, leadsTo: pc(root + 5) };
    });
  return [...own, ...borrowed];
}

/** What a borrowed chord gains by moving on to where it leads, and loses by going elsewhere. */
const LED = 0.35;
const LED_ASTRAY = -1.5;

/** Moves between chord roles that sound like a tune's accompaniment, against those that do not. */
const MOVES: Record<string, number> = { DT: 0.25, SD: 0.15, TS: 0.05, TD: 0.05, ST: 0, DS: -0.45 };

export const HARMONY_WEIGHTS = {
  /** A tone of the melody outside the chord, against one inside it. */
  outside: 1.5,
  /** Changing chord within a bar, and at a bar line. */
  changeInside: 0.8,
  changeAtBar: 0.05,
  /** Notes that begin on a bar line and are held tell where the bars are. */
  accent: 0.35,
};

const MAX_METERS = 200;
const MAX_BEATS = 4000;

function barLength(meter: HarmonyMeter) {
  return (meter.numerator * 4) / meter.denominator;
}

/** How long one chord lasts at the least: half a bar where a bar has two halves, else a bar. */
function chordUnit(meter: HarmonyMeter) {
  const bar = barLength(meter);
  const compound = meter.denominator === 8 && meter.numerator % 3 === 0 && meter.numerator > 3;
  if (compound) {
    return meter.numerator % 6 === 0 ? bar / 2 : 1.5;
  }
  return meter.numerator === 4 ? bar / 2 : bar;
}

type Slot = { start: number; end: number; atBar: boolean };

function slotsOf(meters: HarmonyMeter[], pickup: number, end: number): Slot[] {
  const slots: Slot[] = [];
  meters.forEach((meter, index) => {
    const bar = barLength(meter);
    const unit = chordUnit(meter);
    const stop = Math.min(end, meters[index + 1]?.at ?? end);
    let at = meter.at;
    if (index === 0 && pickup > 0) {
      slots.push({ start: at, end: Math.min(stop, at + pickup), atBar: true });
      at += pickup;
    }
    const first = at;
    for (let count = 0; at < stop - 1e-6; count += 1) {
      const position = count * unit;
      const inBar = position - Math.floor(position / bar + 1e-6) * bar;
      at = first + (count + 1) * unit;
      slots.push({ start: first + position, end: Math.min(stop, at), atBar: inBar < 1e-6 });
    }
  });
  return slots;
}

/**
 * Chords for a melody that has none: the sequence that holds the melody's notes best while
 * moving the way accompaniments of such tunes move. The file does not say where the first full
 * bar starts (many songs begin with a pickup), so every place is tried and the best one kept.
 * With the year of the song, the chords are then chosen anew, in the same bars, to suit its time.
 */
export function estimateChords(
  melody: HarmonyNote[],
  meters: HarmonyMeter[],
  key: HarmonyKey,
  year?: number,
  weights = HARMONY_WEIGHTS,
): HarmonyChord[] {
  if (melody.length === 0) {
    return [];
  }
  const end = Math.max(...melody.map((note) => note.end));
  const usable = meters.length > 0 ? meters : [{ at: 0, numerator: 4, denominator: 4 }];
  // bars no song has (a broken or hostile file) are not worth a search
  if (usable.length > MAX_METERS || usable.some((meter) => barLength(meter) < 1 || barLength(meter) > 8)) {
    return [];
  }
  if (end > MAX_BEATS) {
    return [];
  }
  const candidates = candidatesOf(key);
  const bar = barLength(usable[0]);
  let best: { score: number; chords: HarmonyChord[]; slots: Slot[] } | null = null;
  for (let pickup = 0; pickup < bar - 1e-6; pickup += 0.5) {
    const slots = slotsOf(usable, pickup, end);
    const found = harmonize(melody, slots, candidates, weights);
    let score = found.score / Math.max(1, slots.length);
    let accents = 0;
    let held = 0;
    const barStarts = slots.filter((slot) => slot.atBar && slot.start >= pickup);
    for (const note of melody) {
      const length = Math.min(note.end - note.start, 3);
      held += length;
      if (barStarts.some((slot) => Math.abs(slot.start - note.start) < 0.05)) {
        accents += length;
      }
    }
    score += (weights.accent * accents) / Math.max(1e-6, held);
    if (!best || score > best.score + 1e-9) {
      best = { score, chords: found.chords, slots };
    }
  }
  if (best && year !== undefined) {
    best.chords = harmonize(melody, best.slots, candidatesOfYear(key, melody, year), weights).chords;
  }
  return best ? mergeChords(best.chords) : [];
}

/** The parts of a song between its changes of key. A signature written again starts no new part. */
function partsByKey(melody: HarmonyNote[], signatures: HarmonySignature[]) {
  const changes = [...signatures]
    .sort((a, b) => a.at - b.at)
    .filter((signature, index, all) => index === 0 || signature.fifths !== all[index - 1].fifths);
  const parts: Array<{ start: number; fifths?: number; melody: HarmonyNote[] }> = [];
  for (let index = 0; index < Math.max(1, changes.length); index += 1) {
    const start = index === 0 ? 0 : changes[index].at;
    const end = changes[index + 1]?.at ?? Number.POSITIVE_INFINITY;
    const notes = melody.filter((note) => note.start >= start - 1e-6 && note.start < end - 1e-6);
    if (notes.length > 0) {
      parts.push({ start: parts.length === 0 ? 0 : start, fifths: changes[index]?.fifths, melody: notes });
    }
  }
  return parts;
}

/**
 * Estimated chords for a whole song. Where its key changes, the rest is worked out in the new key,
 * as a tune of its own: the chords of the first key would not hold its notes.
 */
export function estimateSongChords(
  melody: HarmonyNote[],
  meters: HarmonyMeter[],
  signatures: HarmonySignature[],
  year?: number,
): Array<HarmonyChord & { fifths: number }> {
  const parts = partsByKey(melody, signatures);
  return parts.flatMap(({ start, fifths, melody: notes }, index) => {
    const stop = (parts[index + 1]?.start ?? Number.POSITIVE_INFINITY) - start;
    const own = notes.map((note) => ({ ...note, start: note.start - start, end: Math.min(stop, note.end - start) }));
    const inForce = meters.filter((meter) => meter.at <= start).slice(-1);
    const ownMeters = [
      ...inForce.map((meter) => ({ ...meter, at: index === 0 ? meter.at : 0 })),
      ...meters.filter((meter) => meter.at > start && meter.at < start + stop).map((meter) => ({ ...meter, at: meter.at - start })),
    ];
    const key = findKey(own, fifths);
    const chords = estimateChords(own, ownMeters, key, year);
    // a rest before the change of key belongs to the last chord of the part it ends
    const last = chords[chords.length - 1];
    if (last && Number.isFinite(stop)) {
      last.end = stop;
    }
    return chords.map((chord) => ({
      ...chord,
      fifths: key.fifths,
      start: chord.start + start,
      end: chord.end + start,
      strikes: chord.strikes?.map((beat) => beat + start),
    }));
  });
}

function harmonize(melody: HarmonyNote[], slots: Slot[], candidates: Candidate[], weights: typeof HARMONY_WEIGHTS) {
  let from = 0;
  const fits = slots.map((slot) => {
    const share = new Array<number>(12).fill(0);
    let total = 0;
    while (from < melody.length && melody[from].end <= slot.start + 1e-6) {
      from += 1;
    }
    for (let index = from; index < melody.length && melody[index].start < slot.end - 1e-6; index += 1) {
      const note = melody[index];
      const length = Math.min(note.end, slot.end) - Math.max(note.start, slot.start);
      if (length > 0) {
        // the note on the beat the chord comes in on says the most about it
        const weight = length * (Math.abs(note.start - slot.start) < 0.05 ? 1.5 : 1);
        share[pc(note.noteNumber)] += weight;
        total += weight;
      }
    }
    return candidates.map((candidate) => {
      if (total === 0) {
        return 0;
      }
      const inside = candidate.tones.reduce((sum, tone) => sum + share[tone], 0) / total;
      const onRoot = share[candidate.root] / total;
      return inside - weights.outside * (1 - inside) + 0.15 * onRoot + candidate.prior;
    });
  });
  const count = candidates.length;
  const tonic = 0;
  let scores = candidates.map((_, index) => fits[0][index] + (index === tonic ? 0.4 : 0));
  const back: number[][] = [];
  for (let at = 1; at < slots.length; at += 1) {
    const change = slots[at].atBar ? weights.changeAtBar : weights.changeInside;
    const next: number[] = [];
    const origin: number[] = [];
    for (let to = 0; to < count; to += 1) {
      let top = Number.NEGATIVE_INFINITY;
      let source = 0;
      for (let previous = 0; previous < count; previous += 1) {
        const { role, leadsTo } = candidates[previous];
        let move = previous === to ? 0 : (MOVES[role + candidates[to].role] ?? 0) - change;
        if (leadsTo !== undefined && previous !== to) {
          move += leadsTo === candidates[to].root ? LED : LED_ASTRAY;
        }
        if (scores[previous] + move > top) {
          top = scores[previous] + move;
          source = previous;
        }
      }
      next.push(top + fits[at][to]);
      origin.push(source);
    }
    scores = next;
    back.push(origin);
  }
  // a tune comes home at its end, and never stops on a chord that leads on
  scores = scores.map((score, index) => score + (index === tonic ? 0.8 : candidates[index].leadsTo !== undefined ? -3 : 0));
  let state = scores.indexOf(Math.max(...scores));
  const score = scores[state];
  const chosen = [state];
  for (let at = back.length - 1; at >= 0; at -= 1) {
    state = back[at][state];
    chosen.unshift(state);
  }
  const chords = slots.map((slot, index) => ({
    root: candidates[chosen[index]].root,
    quality: candidates[chosen[index]].quality,
    start: slot.start,
    end: slot.end,
    strikes: slot.atBar ? [slot.start] : [],
  }));
  return { score, chords };
}

/** The lowest note the bass may take (F2: lower ones are lost on the speaker of a phone). */
const BASS_FROM = 41;
/** The chord itself lies in this octave (E3 up), under most of the melody. */
const CHORD_FROM = 52;
/** Well under the melody (written at about 90), so that the tune stays in front. */
const BASS_VELOCITY = 50;
const CHORD_VELOCITY = 36;
/** A breath before the next strike, so that a repeated note is heard again. */
export const STRIKE_GAP_BEATS = 0.05;

const atOrAbove = (from: number, tone: number) => from + pc(tone - from);

/** The chords as notes: the root below and the whole chord above it, held until the next strike. */
export function accompany(chords: HarmonyChord[]): Array<Pick<AccompanimentNote, "noteNumber" | "velocity" | "startBeat" | "endBeat">> {
  return chords.flatMap((chord) => {
    const intervals = QUALITIES.find(([name]) => name === chord.quality)?.[1] ?? [];
    const strikes = chord.strikes ?? [chord.start];
    return strikes.flatMap((startBeat, index) => {
      const endBeat = Math.max(startBeat + STRIKE_GAP_BEATS, (strikes[index + 1] ?? chord.end) - STRIKE_GAP_BEATS);
      return [
        { noteNumber: atOrAbove(BASS_FROM, chord.root), velocity: BASS_VELOCITY, startBeat, endBeat },
        ...intervals.map((interval) => ({
          noteNumber: atOrAbove(CHORD_FROM, chord.root + interval),
          velocity: CHORD_VELOCITY,
          startBeat,
          endBeat,
        })),
      ];
    });
  });
}

export function chordName(chord: { root: number; quality: string }, fifths: number) {
  return letterName(chord.root, fifths) + chord.quality;
}

export type ChordLabel = { name: string; startSec: number; leftRatio: number; isActive: boolean };

/**
 * The chords in the window on screen, each at the place it comes in. The one that came in
 * before the window waits at its left edge until the next one arrives there.
 */
export function chordLabelsIn(
  chords: MidiChord[],
  windowStartSec: number,
  windowEndSec: number,
  positionSec: number,
): ChordLabel[] {
  const width = Math.max(0.001, windowEndSec - windowStartSec);
  return chords
    .filter((chord) => chord.startSec < windowEndSec && chord.endSec > windowStartSec)
    .map((chord) => ({
      name: chord.name,
      startSec: chord.startSec,
      leftRatio: Math.max(0, (chord.startSec - windowStartSec) / width),
      isActive: chord.startSec <= positionSec && positionSec < chord.endSec,
    }));
}

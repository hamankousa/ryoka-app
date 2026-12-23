import { melodyNotesOnly } from "./midiPercussion";

export type MidiPitchGuideNote = {
  noteNumber: number;
  startSec: number;
  endSec: number;
  /** The syllable sung on this note, when the file has the words (see midiLyrics.ts). */
  lyric?: string;
  /** The note belongs to the line that is sung. */
  sung?: true;
};

export type MidiPitchGuideBar = {
  noteNumber: number;
  startSec: number;
  endSec: number;
  leftRatio: number;
  widthRatio: number;
  topRatio: number;
  heightRatio: number;
  isActive: boolean;
  /** The note has ended. */
  isPast: boolean;
  lyric?: string;
};

export type MidiPitchGuideFrame = {
  bars: MidiPitchGuideBar[];
  windowStartSec: number;
  windowEndSec: number;
  playheadRatio: number;
  minNote: number;
  maxNote: number;
};

export type MidiPitchGuideOptions = {
  lookBehindSec?: number;
  lookAheadSec?: number;
  durationSec?: number;
};

const DEFAULT_LOOK_BEHIND_SEC = 1;
const DEFAULT_LOOK_AHEAD_SEC = 5;
const MIN_NOTE_FALLBACK = 60;
const MIN_VISIBLE_WIDTH_RATIO = 0.006;
const LANE_HEIGHT_FILL_RATIO = 0.84;
/** More bars than this in the few seconds on screen cannot be told apart; drawing them only costs. */
export const MAX_PITCH_GUIDE_BARS = 240;

type PlayedNote = MidiPitchGuideNote & { channel?: number };

/** What the guide draws of a song: its notes without the drums, each with its syllable if it has one. */
export function toPitchGuideNotes(notes: PlayedNote[]): MidiPitchGuideNote[] {
  return melodyNotesOnly(notes).map((note) => ({
    noteNumber: note.noteNumber,
    startSec: note.startSec,
    endSec: note.endSec,
    ...(note.lyric ? { lyric: note.lyric } : null),
    ...(note.sung ? { sung: true as const } : null),
  }));
}

const sungCache = new WeakMap<MidiPitchGuideNote[], MidiPitchGuideNote[]>();

/**
 * The line that is sung, without the accompaniment, when the file says which one it is (it
 * does when it carries the words). Otherwise every note.
 */
export function sungNotesOnly(notes: MidiPitchGuideNote[]): MidiPitchGuideNote[] {
  const cached = sungCache.get(notes);
  if (cached) {
    return cached;
  }
  const sung = notes.filter((note) => note.sung);
  const result = sung.length > 0 ? sung : notes;
  sungCache.set(notes, result);
  return result;
}

const WORD_ROWS = 3;
const WORD_PUNCTUATION = /[、。，．,.!?！？;；:：]/g;

/** A syllable as it is written above its bar: without the punctuation of the line. */
export function barWord(lyric: string | undefined): string {
  return lyric ? lyric.replace(WORD_PUNCTUATION, "") : "";
}

/**
 * The row each syllable is written in above its bar (by the start of its note), so that the
 * syllables of quick notes do not cover each other: 0 right above the bar, 1 and 2 further up.
 * `secPerChar` is how long the guide takes to move by the width of one character.
 */
export function assignWordRows(notes: MidiPitchGuideNote[], secPerChar: number): Map<number, number> {
  const rows = new Map<number, number>();
  const freeFromSec = new Array<number>(WORD_ROWS).fill(Number.NEGATIVE_INFINITY);
  const withWords = notes.filter((note) => barWord(note.lyric)).sort((a, b) => a.startSec - b.startSec);
  for (const note of withWords) {
    let row = freeFromSec.findIndex((freeFrom) => note.startSec >= freeFrom - 1e-9);
    if (row < 0) {
      // every row is taken: the one that is free first
      row = freeFromSec.indexOf(Math.min(...freeFromSec));
    }
    rows.set(note.startSec, row);
    freeFromSec[row] = note.startSec + Array.from(barWord(note.lyric)).length * secPerChar;
  }
  return rows;
}

/** Tells a note from the others of the song, in the list and among the bars alike. */
export function noteKey(note: { noteNumber: number; startSec: number }) {
  return `${note.noteNumber}:${note.startSec}`;
}

/**
 * Which notes get their name written under their bar. A name is centred on its bar and often wider
 * than a quick note, so one that would run into a name already written is left out: most often the
 * same note again, or, when the bars lie close together, a neighbouring one.
 */
export function assignNoteNames(
  notes: MidiPitchGuideNote[],
  nameWidthSec: (noteNumber: number) => number,
  /** Notes nearer than this in pitch have their names on the same height. */
  sameHeightSemitones: number,
): Set<string> {
  const named = new Set<string>();
  const written: Array<{ noteNumber: number; endSec: number }> = [];
  for (const note of [...notes].sort((a, b) => a.startSec - b.startSec)) {
    const width = nameWidthSec(note.noteNumber);
    const from = (note.startSec + note.endSec) / 2 - width / 2;
    const covered = written.some(
      (other) => from < other.endSec - 1e-9 && Math.abs(other.noteNumber - note.noteNumber) < sameHeightSemitones,
    );
    if (covered) {
      continue;
    }
    named.add(noteKey(note));
    written.push({ noteNumber: note.noteNumber, endSec: from + width });
    if (written.length > 12) {
      written.shift();
    }
  }
  return named;
}

/** The notes sorted by start, with what every frame needs, worked out once per song. */
type PitchGuideIndex = {
  sorted: MidiPitchGuideNote[];
  /** The longest note: how far before the window a note can start and still reach into it. */
  maxLengthSec: number;
  minNote: number;
  maxNote: number;
  lastEndSec: number;
};

const indexCache = new WeakMap<MidiPitchGuideNote[], PitchGuideIndex>();

function indexNotes(notes: MidiPitchGuideNote[]): PitchGuideIndex {
  const cached = indexCache.get(notes);
  if (cached) {
    return cached;
  }
  const sorted = notes
    .filter((note) => Number.isFinite(note.startSec) && Number.isFinite(note.endSec))
    .sort((a, b) => a.startSec - b.startSec);
  let maxLengthSec = 0;
  let lastEndSec = 0;
  for (const note of sorted) {
    maxLengthSec = Math.max(maxLengthSec, note.endSec - note.startSec);
    lastEndSec = Math.max(lastEndSec, note.endSec);
  }
  const index: PitchGuideIndex = { sorted, maxLengthSec, lastEndSec, ...readPitchRange(notes) };
  indexCache.set(notes, index);
  return index;
}

/** The first position in `sorted` whose start is at or after `sec`. */
function firstStartingAtOrAfter(sorted: MidiPitchGuideNote[], sec: number) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle].startSec < sec) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function clampRatio(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function sanitizeWindow(input: number | undefined, fallback: number) {
  if (typeof input !== "number" || !Number.isFinite(input) || input <= 0) {
    return fallback;
  }
  return input;
}

function sanitizeDuration(durationSec: number | undefined) {
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  return durationSec;
}

function readTrackEndSec(index: PitchGuideIndex, durationSec: number | undefined) {
  const safeDuration = sanitizeDuration(durationSec);
  if (safeDuration !== null) {
    return safeDuration;
  }
  return index.lastEndSec > 0 ? index.lastEndSec : null;
}

function readPitchRange(notes: MidiPitchGuideNote[]) {
  if (notes.length === 0) {
    return { minNote: MIN_NOTE_FALLBACK, maxNote: MIN_NOTE_FALLBACK };
  }
  let minNote = Number.POSITIVE_INFINITY;
  let maxNote = Number.NEGATIVE_INFINITY;
  for (const note of notes) {
    const value = Math.round(note.noteNumber);
    minNote = Math.min(minNote, value);
    maxNote = Math.max(maxNote, value);
  }
  return { minNote, maxNote };
}

export function buildMidiPitchGuideFrame(
  notes: MidiPitchGuideNote[],
  positionSec: number,
  options: MidiPitchGuideOptions = {}
): MidiPitchGuideFrame {
  const lookBehindSec = sanitizeWindow(options.lookBehindSec, DEFAULT_LOOK_BEHIND_SEC);
  const lookAheadSec = sanitizeWindow(options.lookAheadSec, DEFAULT_LOOK_AHEAD_SEC);
  const windowDurationSec = lookBehindSec + lookAheadSec;
  const safePositionSec = Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
  const index = indexNotes(notes);
  const trackEndSec = readTrackEndSec(index, options.durationSec);
  let windowStartSec = Math.max(0, safePositionSec - lookBehindSec);
  let windowEndSec = windowStartSec + windowDurationSec;
  if (trackEndSec !== null && windowEndSec > trackEndSec) {
    windowEndSec = trackEndSec;
    windowStartSec = Math.max(0, windowEndSec - windowDurationSec);
  }
  const visibleWindowDurationSec = Math.max(0.001, windowEndSec - windowStartSec);
  const { minNote, maxNote } = index;
  const laneCount = Math.max(1, maxNote - minNote + 1);
  const laneHeightRatio = LANE_HEIGHT_FILL_RATIO / laneCount;
  const lanePaddingRatio = (1 - LANE_HEIGHT_FILL_RATIO) / laneCount / 2;

  // Only the notes near the window are looked at, not the whole song, at every frame.
  const bars: MidiPitchGuideBar[] = [];
  const firstCandidate = firstStartingAtOrAfter(index.sorted, windowStartSec - index.maxLengthSec);
  for (let position = firstCandidate; position < index.sorted.length; position += 1) {
    const note = index.sorted[position];
    if (note.startSec >= windowEndSec || bars.length >= MAX_PITCH_GUIDE_BARS) {
      break;
    }
    if (note.endSec <= windowStartSec) {
      continue;
    }
    const clippedStartSec = Math.max(windowStartSec, note.startSec);
    const clippedEndSec = Math.max(clippedStartSec + 0.001, Math.min(windowEndSec, note.endSec));
    const leftRatio = clampRatio((clippedStartSec - windowStartSec) / visibleWindowDurationSec);
    const rawWidthRatio = (clippedEndSec - clippedStartSec) / visibleWindowDurationSec;
    const widthRatio = clampRatio(Math.max(MIN_VISIBLE_WIDTH_RATIO, rawWidthRatio));
    const noteOffset = maxNote - Math.round(note.noteNumber);
    const topRatio = clampRatio(noteOffset / laneCount + lanePaddingRatio);
    const isActive = note.startSec <= safePositionSec && safePositionSec < note.endSec;

    bars.push({
      noteNumber: note.noteNumber,
      startSec: note.startSec,
      endSec: note.endSec,
      leftRatio,
      widthRatio,
      topRatio,
      heightRatio: laneHeightRatio,
      isActive,
      isPast: note.endSec <= safePositionSec,
      ...(note.lyric ? { lyric: note.lyric } : null),
    });
  }

  bars.sort((a, b) => {
    if (Math.abs(a.startSec - b.startSec) > 0.0001) {
      return a.startSec - b.startSec;
    }
    return a.noteNumber - b.noteNumber;
  });

  return {
    bars,
    minNote,
    maxNote,
    windowStartSec,
    windowEndSec,
    playheadRatio: clampRatio((safePositionSec - windowStartSec) / visibleWindowDurationSec),
  };
}

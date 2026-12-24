import { strum } from "../../domain/chordVoice";
import {
  HarmonyMeter,
  HarmonyNote,
  HarmonySignature,
  MidiHarmony,
  accompany,
  chordName,
  estimateSongChords,
  findKey,
  readChords,
} from "../../domain/midiHarmony";
import { cleanLyricSyllable, decodeMidiText } from "../../domain/midiLyrics";
import { isPercussionNote } from "../../domain/midiPercussion";
import {
  MAX_MIDI_DURATION_SEC,
  MIDI_TOO_LONG_MESSAGE,
  MIDI_UNSUPPORTED_MESSAGE,
  MidiFileError,
  parseMidiSafely,
} from "./midiSafety";

type MidiEventLike = {
  deltaTime?: number;
  type?: string;
  noteNumber?: number;
  velocity?: number;
  channel?: number;
  microsecondsPerBeat?: number;
  text?: string;
  /** Of a keySignature event: sharps (positive) or flats (negative). */
  key?: number;
  numerator?: number;
  denominator?: number;
};

export type MidiNote = {
  channel: number;
  noteNumber: number;
  velocity: number;
  startSec: number;
  endSec: number;
  /** The syllable sung on this note, when the file carries the words. */
  lyric?: string;
  /** Set on the notes of the sung line (the tune the words belong to), when the file has words. */
  sung?: true;
};

export type MidiSchedule = {
  notes: MidiNote[];
  durationSec: number;
  /** The key and the chords, for the screen. */
  harmony: MidiHarmony;
};

const DEFAULT_MICROSECONDS_PER_BEAT = 500_000;

type TempoPoint = { tick: number; microsecondsPerBeat: number };

/** Every tempo in the file, in playing order (a few songs slow down or speed up partway). */
function collectTempoPoints(tracks: MidiEventLike[][]): TempoPoint[] {
  const points: TempoPoint[] = [];
  for (const track of tracks) {
    let tick = 0;
    for (const event of track) {
      tick += event.deltaTime ?? 0;
      if (event.type === "setTempo" && event.microsecondsPerBeat) {
        points.push({ tick, microsecondsPerBeat: event.microsecondsPerBeat });
      }
    }
  }
  points.sort((a, b) => a.tick - b.tick);
  if (points.length === 0 || points[0].tick > 0) {
    points.unshift({ tick: 0, microsecondsPerBeat: DEFAULT_MICROSECONDS_PER_BEAT });
  }
  return points;
}

function createTickToSeconds(points: TempoPoint[], ticksPerBeat: number) {
  const secondsPerTick = points.map((point) => point.microsecondsPerBeat / 1_000_000 / ticksPerBeat);
  const startSec = [0];
  for (let i = 1; i < points.length; i += 1) {
    startSec[i] = startSec[i - 1] + (points[i].tick - points[i - 1].tick) * secondsPerTick[i - 1];
  }
  return (tick: number) => {
    // the last tempo that starts at or before this tick (binary search: a file may hold thousands)
    let low = 0;
    let high = points.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (points[middle].tick <= tick) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return startSec[low] + (tick - points[low].tick) * secondsPerTick[low];
  };
}

type TimedLyric = { tick: number; text: string };

/**
 * The words of the first verse. A second track of words that runs alongside the first is
 * another verse written under the same notes, and is left out; one that starts after the
 * first has ended is the rest of the song (a refrain on a track of its own).
 */
function wordsToShow(lyricsByTrack: Map<number, TimedLyric[]>) {
  const words: TimedLyric[] = [];
  let lastTick = -1;
  for (const ofTrack of lyricsByTrack.values()) {
    if (ofTrack[0].tick > lastTick) {
      words.push(...ofTrack);
      lastTick = ofTrack[ofTrack.length - 1].tick;
    }
  }
  return words;
}

/**
 * Puts the words on the notes they are sung on. The score program writes the words on a track
 * of their own, at the ticks of the notes of the tune; the tune is the track most of whose
 * notes start with a syllable (an accompaniment shares only some of those ticks).
 */
function attachLyrics(notes: MidiNote[], noteTracks: number[], noteStartTicks: number[], lyrics: TimedLyric[]) {
  if (lyrics.length === 0 || notes.length === 0) {
    return;
  }
  const lyricTicks = new Set(lyrics.map((item) => item.tick));
  const startsWithWord = new Map<number, Set<number>>();
  noteTracks.forEach((track, index) => {
    if (lyricTicks.has(noteStartTicks[index])) {
      const ticks = startsWithWord.get(track) ?? new Set<number>();
      ticks.add(noteStartTicks[index]);
      startsWithWord.set(track, ticks);
    }
  });
  let sungTrack = -1;
  let most = 0;
  for (const [track, ticks] of startsWithWord) {
    if (ticks.size > most || (ticks.size === most && track < sungTrack)) {
      sungTrack = track;
      most = ticks.size;
    }
  }
  if (sungTrack < 0) {
    return;
  }

  // the note of the tune that starts at each tick (the top one, should two start together)
  const noteAtTick = new Map<number, MidiNote>();
  notes.forEach((note, index) => {
    if (noteTracks[index] !== sungTrack) {
      return;
    }
    note.sung = true;
    const other = noteAtTick.get(noteStartTicks[index]);
    if (!other || note.noteNumber > other.noteNumber) {
      noteAtTick.set(noteStartTicks[index], note);
    }
  });

  let previous: MidiNote | undefined;
  for (const item of [...lyrics].sort((a, b) => a.tick - b.tick)) {
    // a syllable with no note of its own (a held sound) goes with the note before it
    const target = noteAtTick.get(item.tick) ?? previous;
    if (!target) {
      continue;
    }
    target.lyric = (target.lyric ?? "") + item.text;
    previous = target;
  }
}

/** `year`: when the song was written, if known; the chords are chosen to suit it. */
export function buildMidiSchedule(midiBytes: Uint8Array, year?: number): MidiSchedule {
  const midi = parseMidiSafely(midiBytes);
  const ticksPerBeat = midi.header.ticksPerBeat;
  if (!ticksPerBeat || ticksPerBeat <= 0) {
    throw new MidiFileError(MIDI_UNSUPPORTED_MESSAGE);
  }

  const tickToSeconds = createTickToSeconds(collectTempoPoints(midi.tracks as MidiEventLike[][]), ticksPerBeat);

  const notes: MidiNote[] = [];
  // for each note, in step with `notes`: the track it is on and the tick it starts at
  const noteTracks: number[] = [];
  const noteStartTicks: number[] = [];
  const noteEndTicks: number[] = [];
  const meters: HarmonyMeter[] = [];
  const signatures: HarmonySignature[] = [];
  const noteOnTicks = new Map<string, { ticks: number; velocity: number }>();
  const lyricsByTrack = new Map<number, TimedLyric[]>();
  let maxTick = 0;

  for (let trackIndex = 0; trackIndex < midi.tracks.length; trackIndex += 1) {
    const track = midi.tracks[trackIndex];
    let tick = 0;
    for (const rawEvent of track) {
      const event = rawEvent as MidiEventLike;
      tick += event.deltaTime ?? 0;
      maxTick = Math.max(maxTick, tick);

      if (event.type === "lyrics" && typeof event.text === "string") {
        const text = cleanLyricSyllable(decodeMidiText(event.text));
        if (text) {
          const ofTrack = lyricsByTrack.get(trackIndex) ?? [];
          ofTrack.push({ tick, text });
          lyricsByTrack.set(trackIndex, ofTrack);
        }
        continue;
      }

      if (event.type === "keySignature" && event.key !== undefined && Math.abs(event.key) <= 7) {
        const at = tick / ticksPerBeat;
        if (signatures.length < 100 && !signatures.some((signature) => signature.at === at)) {
          signatures.push({ at, fifths: event.key });
        }
        continue;
      }
      if (event.type === "timeSignature" && event.numerator && event.denominator) {
        const at = tick / ticksPerBeat;
        if (meters.length < 500 && !meters.some((meter) => meter.at === at)) {
          meters.push({ at, numerator: event.numerator, denominator: event.denominator });
        }
        continue;
      }

      if (event.type === "noteOn" && (event.velocity ?? 0) > 0) {
        const channel = event.channel ?? 0;
        const noteNumber = event.noteNumber ?? 60;
        noteOnTicks.set(`${channel}:${noteNumber}`, {
          ticks: tick,
          velocity: event.velocity ?? 64,
        });
        continue;
      }

      const isNoteOff =
        event.type === "noteOff" || (event.type === "noteOn" && (event.velocity ?? 0) === 0);
      if (!isNoteOff) {
        continue;
      }

      const channel = event.channel ?? 0;
      const noteNumber = event.noteNumber ?? 60;
      const key = `${channel}:${noteNumber}`;
      const start = noteOnTicks.get(key);
      if (!start) {
        continue;
      }
      noteOnTicks.delete(key);

      const endTick = Math.max(tick, start.ticks + 1);
      notes.push({
        channel,
        noteNumber,
        velocity: start.velocity,
        startSec: tickToSeconds(start.ticks),
        endSec: tickToSeconds(endTick),
      });
      noteTracks.push(trackIndex);
      noteStartTicks.push(start.ticks);
      noteEndTicks.push(endTick);
    }
  }

  attachLyrics(notes, noteTracks, noteStartTicks, wordsToShow(lyricsByTrack));

  // a loop, not Math.max(...notes): spreading a long list overflows the call stack
  let durationSec = Math.max(tickToSeconds(maxTick), 0);
  for (const note of notes) {
    if (note.endSec > durationSec) {
      durationSec = note.endSec;
    }
  }
  if (!Number.isFinite(durationSec) || durationSec > MAX_MIDI_DURATION_SEC) {
    throw new MidiFileError(MIDI_TOO_LONG_MESSAGE);
  }
  const inBeats = notes.map((note, index) => ({
    noteNumber: note.noteNumber,
    start: noteStartTicks[index] / ticksPerBeat,
    end: noteEndTicks[index] / ticksPerBeat,
  }));
  const harmony = buildHarmony(notes, inBeats, meters, signatures, (beat) => tickToSeconds(beat * ticksPerBeat), year);
  return { notes, durationSec, harmony };
}

/** A song longer than this many notes is no song of ours: its chords are not worked out. */
const MAX_NOTES_FOR_CHORDS = 5000;

function buildHarmony(
  notes: MidiNote[],
  inBeats: HarmonyNote[],
  meters: HarmonyMeter[],
  signatures: HarmonySignature[],
  beatToSeconds: (beat: number) => number,
  year?: number,
): MidiHarmony {
  const first = [...signatures].sort((a, b) => a.at - b.at)[0]?.fifths;
  if (notes.length > MAX_NOTES_FOR_CHORDS) {
    return { fifths: first ?? 0, chords: [], estimated: false, accompaniment: [], strummed: [] };
  }
  const pitched = notes.map((note, index) => ({ note, beat: inBeats[index] })).filter(({ note }) => !isPercussionNote(note));
  const hasWords = pitched.some(({ note }) => note.sung);
  const inOrder = (list: typeof pitched) => list.map(({ beat }) => beat).sort((a, b) => a.start - b.start);
  const melody = inOrder(pitched.filter(({ note }) => !hasWords || note.sung));
  const key = findKey(melody, first);
  const written = hasWords ? readChords(inOrder(pitched.filter(({ note }) => !note.sung))) : [];
  // without a time signature (the melodies made from recordings) there are no bars to put chords in
  const estimated = written.length === 0 && meters.length > 0;
  const chords = estimated
    ? estimateSongChords(melody, [...meters].sort((a, b) => a.at - b.at), signatures, year)
    : written.map((chord) => ({ ...chord, fifths: key.fifths }));
  const inSeconds = (played: ReturnType<typeof accompany>) =>
    played.map((note) => ({ ...note, startSec: beatToSeconds(note.startBeat), endSec: beatToSeconds(note.endBeat) }));
  return {
    fifths: key.fifths,
    estimated,
    accompaniment: inSeconds(estimated ? accompany(chords) : []),
    strummed: inSeconds(estimated ? strum(chords) : []),
    chords: chords.map((chord) => ({
      name: chordName(chord, chord.fifths),
      startSec: beatToSeconds(chord.start),
      endSec: beatToSeconds(chord.end),
    })),
  };
}


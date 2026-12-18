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
};

export type MidiNote = {
  channel: number;
  noteNumber: number;
  velocity: number;
  startSec: number;
  endSec: number;
};

export type MidiSchedule = {
  notes: MidiNote[];
  durationSec: number;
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

export function buildMidiSchedule(midiBytes: Uint8Array): MidiSchedule {
  const midi = parseMidiSafely(midiBytes);
  const ticksPerBeat = midi.header.ticksPerBeat;
  if (!ticksPerBeat || ticksPerBeat <= 0) {
    throw new MidiFileError(MIDI_UNSUPPORTED_MESSAGE);
  }

  const tickToSeconds = createTickToSeconds(collectTempoPoints(midi.tracks as MidiEventLike[][]), ticksPerBeat);

  const notes: MidiNote[] = [];
  const noteOnTicks = new Map<string, { ticks: number; velocity: number }>();
  let maxTick = 0;

  for (const track of midi.tracks) {
    let tick = 0;
    for (const rawEvent of track) {
      const event = rawEvent as MidiEventLike;
      tick += event.deltaTime ?? 0;
      maxTick = Math.max(maxTick, tick);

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
    }
  }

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
  return { notes, durationSec };
}


import { parseMidi, writeMidi } from "midi-file";

import { buildMidiSchedule } from "../../src/features/player/midiParser";
import { renderMidiForPlayback } from "../../src/features/player/midiRender";
import {
  MAX_MIDI_FILE_BYTES,
  MAX_MIDI_NOTES,
  MAX_MIDI_VARIABLE_LENGTH,
  MIDI_BROKEN_MESSAGE,
  MIDI_TOO_LARGE_MESSAGE,
  MIDI_TOO_LONG_MESSAGE,
  MidiFileError,
  assertMidiResponseSize,
  inspectMidiBytes,
} from "../../src/features/player/midiSafety";

type AnyEvent = Record<string, unknown> & { type: string; deltaTime: number };

/** A Standard MIDI File put together by hand, so that it can be broken on purpose. */
function rawSmf(tracks: number[][], { declaredLength }: { declaredLength?: number } = {}) {
  const bytes: number[] = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, 0x01, 0xe0];
  for (const track of tracks) {
    const length = declaredLength ?? track.length;
    bytes.push(0x4d, 0x54, 0x72, 0x6b, (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff);
    for (const byte of track) {
      bytes.push(byte);
    }
  }
  return new Uint8Array(bytes);
}

const NOTE = [0x00, 0x90, 60, 90, 0x83, 0x60, 0x80, 60, 0];
const END = [0x00, 0xff, 0x2f, 0x00];

function written(tracks: unknown[][]) {
  return new Uint8Array(
    writeMidi({ header: { format: 1, numTracks: tracks.length, ticksPerBeat: 480 }, tracks } as Parameters<typeof writeMidi>[0]),
  );
}

describe("MIDI file checks", () => {
  it("accepts an ordinary song and counts what it holds", () => {
    const stats = inspectMidiBytes(rawSmf([[0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, ...NOTE, ...END]]));

    expect(stats).toEqual({ tracks: 1, events: 4, notes: 1, tempoChanges: 1 });
    expect(buildMidiSchedule(rawSmf([[...NOTE, ...END]])).notes).toHaveLength(1);
  });

  it("refuses a number longer than 4 bytes instead of reading backwards forever", () => {
    // the text's length is a 5-byte number, which the parser turned into a negative length
    const negativeLength = rawSmf([[0x00, 0xff, 0x01, 0x8f, 0xff, 0xff, 0xff, 0x7f, ...END]]);
    const longDelta = rawSmf([[0x81, 0x80, 0x80, 0x80, 0x00, 0x90, 60, 90, ...END]]);

    for (const bytes of [negativeLength, longDelta]) {
      expect(() => buildMidiSchedule(bytes)).toThrow(MIDI_BROKEN_MESSAGE);
      expect(() => renderMidiForPlayback(bytes, { tempoRate: 1, program: 0, octaveShift: 0, drumMode: "taiko" })).toThrow(
        MidiFileError,
      );
    }
  });

  it("refuses lengths that run past the end of the file or of the track", () => {
    expect(() => buildMidiSchedule(rawSmf([[...NOTE, ...END]], { declaredLength: 0x80000000 }))).toThrow(MIDI_BROKEN_MESSAGE);
    // a text that claims to be longer than the track
    expect(() => buildMidiSchedule(rawSmf([[0x00, 0xff, 0x01, 0x20, 0x41, ...END]]))).toThrow(MIDI_BROKEN_MESSAGE);
    // an event cut off in the middle
    expect(() => buildMidiSchedule(rawSmf([[0x00, 0x90, 60]]))).toThrow(MIDI_BROKEN_MESSAGE);
  });

  it("turns the parser's own English complaints into a message for the reader", () => {
    const runningStatusFirst = rawSmf([[0x00, 60, 90, ...END]]);
    const notATrack = new Uint8Array([...rawSmf([]).slice(0, 11), 1, 0x01, 0xe0, 0x58, 0x58, 0x58, 0x58, 0, 0, 0, 0]);

    expect(() => buildMidiSchedule(runningStatusFirst)).toThrow(MIDI_BROKEN_MESSAGE);
    expect(() => buildMidiSchedule(notATrack)).toThrow(MIDI_BROKEN_MESSAGE);
    expect(() => buildMidiSchedule(new Uint8Array([1, 2, 3]))).toThrow(MIDI_BROKEN_MESSAGE);
  });

  it("refuses a file that is too big or holds too many notes", () => {
    expect(() => inspectMidiBytes(new Uint8Array(MAX_MIDI_FILE_BYTES + 1))).toThrow(MIDI_TOO_LARGE_MESSAGE);

    const notes: number[] = [];
    for (let index = 0; index <= MAX_MIDI_NOTES; index += 1) {
      notes.push(0x00, 0x90, 60, 90);
    }
    expect(() => buildMidiSchedule(rawSmf([notes.concat(END)]))).toThrow(MIDI_TOO_LARGE_MESSAGE);
  });

  it("refuses a download that announces too many bytes, before reading it", () => {
    const headers = (length: number) => ({ get: (name: string) => (name === "content-length" ? String(length) : null) });

    expect(() => assertMidiResponseSize({ headers: headers(MAX_MIDI_FILE_BYTES + 1) })).toThrow(MIDI_TOO_LARGE_MESSAGE);
    expect(() => assertMidiResponseSize({ headers: headers(9000) })).not.toThrow();
    expect(() => assertMidiResponseSize({ headers: { get: () => null } })).not.toThrow();
  });

  it("refuses a song longer than an hour", () => {
    // 2^28 ticks at 480 ticks per beat and 120 bpm: about 77 hours
    const bytes = written([
      [
        { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 },
        { deltaTime: MAX_MIDI_VARIABLE_LENGTH, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
        { deltaTime: 0, meta: true, type: "endOfTrack" },
      ],
    ]);

    expect(() => buildMidiSchedule(bytes)).toThrow(MIDI_TOO_LONG_MESSAGE);
  });

  it("finds the right tempo among thousands of changes, and handles many notes", () => {
    const tempoTrack: unknown[] = [];
    for (let index = 0; index < 4000; index += 1) {
      // alternating 120 and 60 bpm, one beat each
      tempoTrack.push({ deltaTime: index === 0 ? 0 : 480, meta: true, type: "setTempo", microsecondsPerBeat: index % 2 ? 1_000_000 : 500_000 });
    }
    tempoTrack.push({ deltaTime: 0, meta: true, type: "endOfTrack" });
    const noteTrack: unknown[] = [];
    for (let index = 0; index < 4000; index += 1) {
      noteTrack.push({ deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 });
      noteTrack.push({ deltaTime: 480, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 });
    }
    noteTrack.push({ deltaTime: 0, meta: true, type: "endOfTrack" });

    const schedule = buildMidiSchedule(written([tempoTrack, noteTrack]));

    expect(schedule.notes).toHaveLength(4000);
    // beat 2001 starts after 1001 fast beats (0.5 s) and 1000 slow ones (1 s)
    expect(schedule.notes[2001].startSec).toBeCloseTo(1001 * 0.5 + 1000 * 1, 5);
    expect(schedule.durationSec).toBeCloseTo(2000 * 0.5 + 2000 * 1, 5);
  });
});

describe("renderMidiForPlayback with very long gaps", () => {
  it("splits a gap the format cannot hold into empty events instead of never finishing", () => {
    // nine lyrics, each the longest gap there is; dropping them leaves a gap of over 2^31 ticks
    const lyrics = Array.from({ length: 9 }, () => ({ deltaTime: MAX_MIDI_VARIABLE_LENGTH, meta: true, type: "lyrics", text: "あ" }));
    const source = written([
      [
        ...lyrics,
        { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 },
        { deltaTime: 480, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
        { deltaTime: 0, meta: true, type: "endOfTrack" },
      ],
    ]);

    const rendered = renderMidiForPlayback(source, { tempoRate: 1, program: 0, octaveShift: 0, drumMode: "taiko" });
    const events = (parseMidi(rendered).tracks as unknown as AnyEvent[][]).flat();

    let tick = 0;
    let noteOnTick = -1;
    for (const event of events) {
      expect(event.deltaTime).toBeLessThanOrEqual(MAX_MIDI_VARIABLE_LENGTH);
      tick += event.deltaTime;
      if (event.type === "noteOn") {
        noteOnTick = tick;
      }
    }
    expect(noteOnTick).toBe(9 * MAX_MIDI_VARIABLE_LENGTH);
    expect(events.some((event) => event.type === "lyrics")).toBe(false);
  });
});

import { parseMidi, writeMidi } from "midi-file";

import { buildMidiSchedule } from "../../src/features/player/midiParser";
import {
  MidiRenderOptions,
  base64ToBytes,
  bytesToBase64,
  renderMidiForPlayback,
} from "../../src/features/player/midiRender";

type AnyEvent = Record<string, unknown> & { type: string; deltaTime: number };

const AS_WRITTEN: MidiRenderOptions = { tempoRate: 1, program: 0, octaveShift: 0, drumMode: "taiko" };

/** A tune on channel 1, a bass drum on channel 10, and a lyrics track, like the real song files. */
function songBytes() {
  return new Uint8Array(
    writeMidi({
      header: { format: 1, numTracks: 4, ticksPerBeat: 384 },
      tracks: [
        [
          { deltaTime: 0, meta: true, type: "trackName", text: "song" },
          { deltaTime: 0, meta: true, type: "setTempo", microsecondsPerBeat: 600_000 },
          { deltaTime: 768, meta: true, type: "endOfTrack" },
        ],
        [
          { deltaTime: 0, type: "programChange", channel: 0, programNumber: 24 },
          { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 62, velocity: 90 },
          { deltaTime: 384, type: "noteOff", channel: 0, noteNumber: 62, velocity: 0 },
          { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 120, velocity: 90 },
          { deltaTime: 384, type: "noteOff", channel: 0, noteNumber: 120, velocity: 0 },
          { deltaTime: 0, meta: true, type: "endOfTrack" },
        ],
        [
          { deltaTime: 0, meta: true, type: "lyrics", text: "み" },
          { deltaTime: 384, meta: true, type: "lyrics", text: "や" },
          { deltaTime: 0, meta: true, type: "endOfTrack" },
        ],
        [
          { deltaTime: 0, type: "programChange", channel: 9, programNumber: 0 },
          { deltaTime: 384, type: "noteOn", channel: 9, noteNumber: 36, velocity: 90 },
          { deltaTime: 96, type: "noteOff", channel: 9, noteNumber: 36, velocity: 0 },
          { deltaTime: 0, meta: true, type: "endOfTrack" },
        ],
      ],
    } as Parameters<typeof writeMidi>[0]),
  );
}

function render(options: Partial<MidiRenderOptions> = {}) {
  const bytes = renderMidiForPlayback(songBytes(), { ...AS_WRITTEN, ...options });
  const midi = parseMidi(bytes);
  const events = (midi.tracks as unknown as AnyEvent[][]).flat();
  return { bytes, midi, events, schedule: buildMidiSchedule(bytes) };
}

describe("renderMidiForPlayback", () => {
  it("keeps the notes and their timing when nothing is changed", () => {
    const before = buildMidiSchedule(songBytes());
    const { schedule, midi } = render();

    // what sounds is kept; the words (and which line is sung) are not written for the player
    expect(schedule.notes).toEqual(before.notes.map(({ lyric: _lyric, sung: _sung, ...sound }) => sound));
    expect(schedule.durationSec).toBeCloseTo(before.durationSec, 6);
    expect(midi.header.ticksPerBeat).toBe(384);
  });

  it("drops text such as lyrics, and the track that held only those", () => {
    const { events, midi } = render();

    expect(events.some((event) => event.type === "lyrics" || event.type === "trackName")).toBe(false);
    expect(midi.tracks).toHaveLength(3);
    expect(midi.header.numTracks).toBe(3);
    for (const track of midi.tracks as unknown as AnyEvent[][]) {
      expect(track[track.length - 1].type).toBe("endOfTrack");
    }
  });

  it("plays faster or slower by scaling the tempo", () => {
    const normal = render();
    const fast = render({ tempoRate: 2 });
    const slow = render({ tempoRate: 0.5 });

    expect(fast.events.find((event) => event.type === "setTempo")?.microsecondsPerBeat).toBe(300_000);
    expect(fast.schedule.durationSec).toBeCloseTo(normal.schedule.durationSec / 2, 6);
    expect(slow.schedule.durationSec).toBeCloseTo(normal.schedule.durationSec * 2, 6);
  });

  it("adds a tempo when the file has none", () => {
    const bytes = new Uint8Array(
      writeMidi({
        header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
        tracks: [
          [
            { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 },
            { deltaTime: 480, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
            { deltaTime: 0, meta: true, type: "endOfTrack" },
          ],
        ],
      } as Parameters<typeof writeMidi>[0]),
    );

    const rendered = renderMidiForPlayback(bytes, { ...AS_WRITTEN, tempoRate: 2 });

    expect(buildMidiSchedule(rendered).durationSec).toBeCloseTo(0.25, 6);
  });

  it("sets the chosen instrument on the melody channel and ignores the file's own choice", () => {
    const { events } = render({ program: 73 });
    const programs = events.filter((event) => event.type === "programChange");

    expect(programs).toEqual([
      expect.objectContaining({ channel: 0, programNumber: 73, deltaTime: 0 }),
      expect.objectContaining({ channel: 9, programNumber: 0 }),
    ]);
  });

  it("moves the melody by octaves, dropping notes that leave the MIDI range, and leaves the drum alone", () => {
    const up = render({ octaveShift: 1 });

    expect(up.schedule.notes.map((note) => [note.channel, note.noteNumber])).toEqual([
      [0, 74],
      [9, 36],
    ]);
    const down = render({ octaveShift: -1 });
    expect(down.schedule.notes.map((note) => note.noteNumber).sort((a, b) => a - b)).toEqual([36, 50, 108]);
  });

  it("drum mode: off removes the drum part", () => {
    const { schedule, events } = render({ drumMode: "off" });

    expect(schedule.notes.every((note) => note.channel === 0)).toBe(true);
    expect(events.filter((event) => event.type === "noteOn")).toHaveLength(2);
  });

  it("drum mode: original plays the drum part as low notes of the melody instrument", () => {
    const { schedule } = render({ drumMode: "original", octaveShift: 1 });

    expect(schedule.notes.map((note) => [note.channel, note.noteNumber])).toEqual([
      [0, 74],
      [0, 48],
    ]);
  });

  it("drum mode: taiko keeps the hit on the percussion channel at the same time", () => {
    const { schedule } = render({ drumMode: "taiko" });
    const drum = schedule.notes.find((note) => note.channel === 9);

    expect(drum?.noteNumber).toBe(36);
    expect(drum?.startSec).toBeCloseTo(0.6, 6);
  });
});

describe("base64 helpers", () => {
  it("round-trips bytes of every length remainder", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 255, 256]) {
      const bytes = new Uint8Array(length).map((_, index) => (index * 37 + 11) % 256);
      const text = bytesToBase64(bytes);

      expect(text).toBe(Buffer.from(bytes).toString("base64"));
      expect(Array.from(base64ToBytes(text))).toEqual(Array.from(bytes));
    }
  });

  it("adds the chords on a channel of their own, at their beats, with the chosen instrument", () => {
    const accompaniment = [
      { noteNumber: 43, velocity: 50, startBeat: 0, endBeat: 0.95 },
      { noteNumber: 43, velocity: 50, startBeat: 1, endBeat: 1.95 },
    ];
    const plain = render({ tempoRate: 2, octaveShift: 1, program: 11 });
    const { events, schedule } = render({ tempoRate: 2, octaveShift: 1, program: 11, accompaniment });
    const added = schedule.notes.filter((note) => note.channel !== 0 && note.channel !== 9);

    // an octave up, at twice the tempo (0.6 s a beat as written)
    expect(added.map((note) => [note.noteNumber, note.velocity])).toEqual([[55, 50], [55, 50]]);
    expect(added[1].startSec).toBeCloseTo(0.3, 3);
    expect(schedule.notes.length).toBe(plain.schedule.notes.length + 2);
    expect(schedule.durationSec).toBeCloseTo(plain.schedule.durationSec, 6);
    expect(events).toContainEqual(expect.objectContaining({ type: "programChange", channel: added[0].channel, programNumber: 11 }));

    // or with an instrument of their own, the tune keeping its one
    const guitar = render({ tempoRate: 2, octaveShift: 1, program: 11, accompaniment, accompanimentProgram: 25 });
    expect(guitar.events).toContainEqual(expect.objectContaining({ type: "programChange", channel: added[0].channel, programNumber: 25 }));
    expect(guitar.events).toContainEqual(expect.objectContaining({ type: "programChange", channel: 0, programNumber: 11 }));
  });
});

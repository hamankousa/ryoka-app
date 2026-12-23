import { writeMidi } from "midi-file";

import { cleanLyricSyllable, decodeMidiText } from "../../src/domain/midiLyrics";
import { buildMidiSchedule } from "../../src/features/player/midiParser";

/** What the parser hands over: every byte of the UTF-8 text as one character. */
function asBytes(text: string) {
  return Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join("");
}

const note = (deltaTime: number, noteNumber: number, on: boolean, channel = 0) => ({
  deltaTime,
  channel,
  type: on ? ("noteOn" as const) : ("noteOff" as const),
  noteNumber,
  velocity: on ? 90 : 0,
});
const lyric = (deltaTime: number, text: string) => ({
  deltaTime,
  meta: true as const,
  type: "lyrics" as const,
  text: asBytes(text),
});
const end = { deltaTime: 0, meta: true as const, type: "endOfTrack" as const };
const control = [{ deltaTime: 0, meta: true as const, type: "setTempo" as const, microsecondsPerBeat: 500_000 }, end];

function build(tracks: unknown[][]) {
  const bytes = writeMidi({
    header: { format: 1, numTracks: tracks.length, ticksPerBeat: 480 },
    tracks: tracks as never,
  });
  return buildMidiSchedule(new Uint8Array(bytes));
}

describe("decodeMidiText", () => {
  it("reads the bytes as UTF-8", () => {
    expect(decodeMidiText(asBytes("みやこぞ"))).toBe("みやこぞ");
    expect(decodeMidiText(asBytes("サタン、"))).toBe("サタン、");
    expect(decodeMidiText("Stein")).toBe("Stein");
    expect(decodeMidiText(asBytes("𠮷"))).toBe("𠮷");
  });

  it("drops bytes that are not UTF-8 instead of showing broken characters", () => {
    expect(decodeMidiText("aÿb")).toBe("ab");
    expect(decodeMidiText(asBytes("み").slice(0, 2))).toBe("");
    expect(decodeMidiText(`${asBytes("み").slice(0, 2)}x`)).toBe("x");
  });
});

describe("cleanLyricSyllable", () => {
  it("removes the score program's joining marks and spaces", () => {
    expect(cleanLyricSyllable("つ~ね")).toBe("つね");
    expect(cleanLyricSyllable("く ー")).toBe("くー");
    expect(cleanLyricSyllable("　")).toBe("");
    expect(cleanLyricSyllable(" れ、 ")).toBe("れ、");
  });

  it("removes the marks of the score that are not sung", () => {
    expect(cleanLyricSyllable("く|")).toBe("く");
    expect(cleanLyricSyllable("ずー]")).toBe("ずー");
    // brackets around a sound are how the songbook writes it: kept
    expect(cleanLyricSyllable("(ん)")).toBe("(ん)");
  });

  it("removes characters that cannot be shown", () => {
    expect(cleanLyricSyllable("\u007f")).toBe("");
    expect(cleanLyricSyllable("み\u0000や\u200b")).toBe("みや");
  });
});

describe("buildMidiSchedule (the words written in the file)", () => {
  it("puts each syllable on the note of the sung line that starts with it", () => {
    const schedule = build([
      control,
      [note(0, 60, true), note(480, 60, false), note(0, 62, true), note(480, 62, false), note(0, 64, true), note(960, 64, false), end],
      [lyric(0, "み"), lyric(480, "や"), lyric(480, "こ、"), end],
    ]);

    const sung = [...schedule.notes].sort((a, b) => a.startSec - b.startSec);
    expect(sung.map((item) => item.lyric)).toEqual(["み", "や", "こ、"]);
    expect(sung.every((item) => item.sung)).toBe(true);
  });

  it("tells the sung line from an accompaniment that plays at the same time", () => {
    const schedule = build([
      control,
      // chords: three notes together, twice
      [note(0, 48, true), note(0, 52, true), note(0, 55, true), note(960, 48, false), note(0, 52, false), note(0, 55, false), end],
      // the tune, on its own track
      [note(0, 67, true, 1), note(480, 67, false, 1), note(0, 69, true, 1), note(480, 69, false, 1), end],
      [lyric(0, "あ"), lyric(480, "き"), end],
    ]);

    const tune = schedule.notes.filter((item) => item.sung).sort((a, b) => a.startSec - b.startSec);
    expect(tune.map((item) => [item.noteNumber, item.lyric])).toEqual([
      [67, "あ"],
      [69, "き"],
    ]);
    const chords = schedule.notes.filter((item) => !item.sung);
    expect(chords).toHaveLength(3);
    expect(chords.every((item) => item.lyric === undefined)).toBe(true);
  });

  it("adds a syllable with no note of its own (a held 'ー') to the one before", () => {
    const schedule = build([
      control,
      [note(0, 60, true), note(960, 60, false), note(0, 62, true), note(480, 62, false), end],
      [lyric(0, "き"), lyric(480, "ー、"), lyric(480, "そ"), end],
    ]);

    const sung = [...schedule.notes].sort((a, b) => a.startSec - b.startSec);
    expect(sung.map((item) => item.lyric)).toEqual(["きー、", "そ"]);
  });

  it("uses the first line of words only (a second one is another verse)", () => {
    const schedule = build([
      control,
      [note(0, 60, true), note(480, 60, false), note(0, 62, true), note(480, 62, false), end],
      [lyric(0, "き"), lyric(480, "び"), end],
      [lyric(0, "ち"), lyric(480, "か"), end],
    ]);

    const sung = [...schedule.notes].sort((a, b) => a.startSec - b.startSec);
    expect(sung.map((item) => item.lyric)).toEqual(["き", "び"]);
  });

  it("leaves a file without words as it was", () => {
    const schedule = build([control, [note(0, 60, true), note(480, 60, false), end]]);

    expect(schedule.notes[0].lyric).toBeUndefined();
    expect(schedule.notes[0].sung).toBeUndefined();
  });

  it("skips syllables that are empty once cleaned, and keeps joined ones whole", () => {
    const schedule = build([
      control,
      [note(0, 60, true), note(480, 60, false), note(0, 62, true), note(480, 62, false), end],
      [lyric(0, "つ~ね"), lyric(240, "　"), lyric(240, "に"), end],
    ]);

    const sung = [...schedule.notes].sort((a, b) => a.startSec - b.startSec);
    expect(sung.map((item) => item.lyric)).toEqual(["つね", "に"]);
  });

  it("takes a second track of words as the rest of the song when it starts after the first has ended", () => {
    const schedule = build([
      control,
      [note(0, 60, true), note(480, 60, false), note(0, 62, true), note(480, 62, false), note(0, 64, true), note(480, 64, false), note(0, 65, true), note(480, 65, false), end],
      [lyric(0, "と"), lyric(480, "わ"), end],
      // the refrain, written on a track of its own
      [lyric(960, "い"), lyric(480, "ざ"), end],
    ]);

    expect(schedule.notes.map((item) => item.lyric)).toEqual(["と", "わ", "い", "ざ"]);
  });

  it("keeps the note of the higher voice when two of the sung line start together", () => {
    const schedule = build([
      control,
      [note(0, 60, true), note(0, 67, true), note(480, 60, false), note(0, 67, false), end],
      [lyric(0, "あ"), end],
    ]);

    expect(schedule.notes.find((item) => item.noteNumber === 67)?.lyric).toBe("あ");
    expect(schedule.notes.find((item) => item.noteNumber === 60)?.lyric).toBeUndefined();
  });
});

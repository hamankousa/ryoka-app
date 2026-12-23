import {
  assignNoteNames,
  MAX_PITCH_GUIDE_BARS,
  assignWordRows,
  barWord,
  buildMidiPitchGuideFrame,
  sungNotesOnly,
  toPitchGuideNotes,
} from "../../src/domain/midiPitchGuide";

describe("buildMidiPitchGuideFrame", () => {
  it("builds visible bars from notes around playhead", () => {
    const frame = buildMidiPitchGuideFrame(
      [
        { noteNumber: 60, startSec: 0, endSec: 2 },
        { noteNumber: 64, startSec: 1.5, endSec: 3 },
        { noteNumber: 67, startSec: 8, endSec: 9 },
      ],
      2,
      { lookBehindSec: 1, lookAheadSec: 3 }
    );

    expect(frame.windowStartSec).toBeCloseTo(1, 5);
    expect(frame.windowEndSec).toBeCloseTo(5, 5);
    expect(frame.playheadRatio).toBeCloseTo(0.25, 5);
    expect(frame.bars).toHaveLength(2);

    const first = frame.bars[0];
    expect(first.noteNumber).toBe(60);
    expect(first.leftRatio).toBeCloseTo(0, 5);
    expect(first.widthRatio).toBeCloseTo(0.25, 5);
    expect(first.isActive).toBe(false);

    const second = frame.bars[1];
    expect(second.noteNumber).toBe(64);
    expect(second.leftRatio).toBeCloseTo(0.125, 5);
    expect(second.widthRatio).toBeCloseTo(0.375, 5);
    expect(second.isActive).toBe(true);
    expect(second.topRatio).toBeLessThan(first.topRatio);
  });

  it("returns empty bars when notes are empty", () => {
    const frame = buildMidiPitchGuideFrame([], 4);

    expect(frame.bars).toEqual([]);
    expect(frame.minNote).toBe(60);
    expect(frame.maxNote).toBe(60);
    expect(frame.playheadRatio).toBeCloseTo(1 / 6, 5);
  });

  it("clamps guide window near song end to avoid end-of-track acceleration", () => {
    const frame = buildMidiPitchGuideFrame(
      [
        { noteNumber: 62, startSec: 9.5, endSec: 11.5 },
        { noteNumber: 65, startSec: 11.2, endSec: 12 },
      ],
      11.5,
      { durationSec: 12 }
    );

    expect(frame.windowStartSec).toBeCloseTo(6, 5);
    expect(frame.windowEndSec).toBeCloseTo(12, 5);
    expect(frame.playheadRatio).toBeCloseTo(11 / 12, 5);
  });

  it("finds the notes on screen also when they come out of order, including a long one from before", () => {
    const notes = [
      { noteNumber: 67, startSec: 30, endSec: 31 },
      { noteNumber: 64, startSec: 11, endSec: 12 },
      { noteNumber: 60, startSec: 0, endSec: 20 },
      { noteNumber: 62, startSec: 2, endSec: 3 },
    ];

    const frame = buildMidiPitchGuideFrame(notes, 10, { lookBehindSec: 1, lookAheadSec: 3 });

    expect(frame.bars.map((bar) => bar.noteNumber)).toEqual([60, 64]);
    expect(frame.minNote).toBe(60);
    expect(frame.maxNote).toBe(67);
  });

  it("draws at most a few hundred bars, however many notes the song crams into the window", () => {
    const notes = Array.from({ length: 100_000 }, (_, index) => ({
      noteNumber: 40 + (index % 40),
      startSec: index * 0.0001,
      endSec: index * 0.0001 + 0.5,
    }));

    const frame = buildMidiPitchGuideFrame(notes, 3);

    expect(frame.bars.length).toBe(MAX_PITCH_GUIDE_BARS);
    // the same song again (every frame) reuses the sorted notes
    const started = Date.now();
    for (let step = 0; step < 200; step += 1) {
      buildMidiPitchGuideFrame(notes, 3 + step * 0.01);
    }
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("toPitchGuideNotes", () => {
  it("keeps the syllable and the mark of the sung line, and leaves the drums out", () => {
    const notes = toPitchGuideNotes([
      { channel: 0, noteNumber: 60, startSec: 0, endSec: 1, lyric: "み", sung: true },
      { channel: 0, noteNumber: 62, startSec: 1, endSec: 2, sung: true },
      { channel: 1, noteNumber: 48, startSec: 0, endSec: 2 },
      { channel: 9, noteNumber: 36, startSec: 0, endSec: 0.1 },
    ]);

    expect(notes).toEqual([
      { noteNumber: 60, startSec: 0, endSec: 1, lyric: "み", sung: true },
      { noteNumber: 62, startSec: 1, endSec: 2, sung: true },
      { noteNumber: 48, startSec: 0, endSec: 2 },
    ]);
  });
});

describe("sungNotesOnly", () => {
  it("keeps only the line that is sung when the file says which one it is", () => {
    const notes = [
      { noteNumber: 60, startSec: 0, endSec: 1, lyric: "み", sung: true as const },
      { noteNumber: 48, startSec: 0, endSec: 2 },
    ];

    expect(sungNotesOnly(notes)).toEqual([notes[0]]);
    // the same list every time, so what is built from it is not built again
    expect(sungNotesOnly(notes)).toBe(sungNotesOnly(notes));
  });

  it("keeps every note of a file without words", () => {
    const notes = [
      { noteNumber: 60, startSec: 0, endSec: 1 },
      { noteNumber: 48, startSec: 0, endSec: 2 },
    ];

    expect(sungNotesOnly(notes)).toBe(notes);
  });
});

describe("buildMidiPitchGuideFrame with words", () => {
  it("hands each bar its syllable and says which bars are behind the playhead", () => {
    const frame = buildMidiPitchGuideFrame(
      [
        { noteNumber: 60, startSec: 0, endSec: 1, lyric: "み" },
        { noteNumber: 62, startSec: 1, endSec: 2, lyric: "や" },
        { noteNumber: 64, startSec: 2, endSec: 3 },
      ],
      1.5,
      { lookBehindSec: 2, lookAheadSec: 3 },
    );

    expect(frame.bars.map((bar) => [bar.lyric, bar.isPast, bar.isActive])).toEqual([
      ["み", true, false],
      ["や", false, true],
      [undefined, false, false],
    ]);
  });
});

describe("assignWordRows", () => {
  it("writes the syllables of quick notes in rows above each other, and the rest right above their bars", () => {
    const rows = assignWordRows(
      [
        { noteNumber: 60, startSec: 0, endSec: 0.1, lyric: "か" },
        { noteNumber: 60, startSec: 0.1, endSec: 0.2, lyric: "な" },
        { noteNumber: 60, startSec: 0.2, endSec: 0.3, lyric: "に" },
        { noteNumber: 60, startSec: 1, endSec: 2, lyric: "ー" },
        { noteNumber: 62, startSec: 2, endSec: 3 },
        { noteNumber: 62, startSec: 3, endSec: 4, lyric: "な" },
      ],
      0.25,
    );

    expect([0, 0.1, 0.2, 1, 3].map((startSec) => rows.get(startSec))).toEqual([0, 1, 2, 0, 0]);
    expect(rows.has(2)).toBe(false);
  });

  it("gives a syllable of two characters twice the room", () => {
    const rows = assignWordRows(
      [
        { noteNumber: 60, startSec: 0, endSec: 0.3, lyric: "きょ" },
        { noteNumber: 60, startSec: 0.3, endSec: 0.6, lyric: "う、" },
        { noteNumber: 60, startSec: 0.6, endSec: 0.9, lyric: "も" },
      ],
      0.25,
    );

    // う would start inside きょ; も comes after both (the comma is not written)
    expect([0, 0.3, 0.6].map((startSec) => rows.get(startSec))).toEqual([0, 1, 0]);
  });
});

describe("barWord", () => {
  it("leaves the punctuation of the line out of what is written above a bar", () => {
    expect(barWord("の、")).toBe("の");
    expect(barWord("der,")).toBe("der");
    expect(barWord(undefined)).toBe("");
  });
});

describe("assignNoteNames", () => {
  const note = (noteNumber: number, startSec: number, length = 0.2) => ({ noteNumber, startSec, endSec: startSec + length });
  const names = (notes: Array<ReturnType<typeof note>>, sameHeight = 1) => [
    ...assignNoteNames(notes, () => 0.3, sameHeight),
  ];

  it("names a note again only when there is room after the last time", () => {
    expect(names([note(68, 0), note(68, 0.2), note(68, 0.4)])).toEqual(["68:0", "68:0.4"]);
  });

  it("names quick notes of different heights, unless the bars lie too close together", () => {
    expect(names([note(68, 0), note(66, 0.2)])).toEqual(["68:0", "66:0.2"]);
    expect(names([note(68, 0), note(66, 0.2)], 3)).toEqual(["68:0"]);
  });
});

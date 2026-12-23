import {
  HarmonyNote,
  accompany,
  chordLabelsIn,
  chordName,
  estimateChords,
  findKey,
  readChords,
  recognizeChord,
} from "../../src/domain/midiHarmony";

/** Notes one after another: [pitch, length in quarter notes]. */
function tune(notes: Array<[number, number]>, start = 0): HarmonyNote[] {
  let at = start;
  return notes.map(([noteNumber, length]) => {
    at += length;
    return { noteNumber, start: at - length, end: at };
  });
}

describe("recognizeChord", () => {
  const name = (notes: number[], fifths = 0) => {
    const chord = recognizeChord(notes);
    return chord && chordName(chord, fifths);
  };

  it("names chords by their notes", () => {
    expect(name([60, 64, 67])).toBe("C");
    expect(name([57, 60, 64])).toBe("Am");
    expect(name([67, 71, 74, 77])).toBe("G7");
    expect(name([62, 65, 69, 72])).toBe("Dm7");
    expect(name([60, 65, 67, 70], -1)).toBe("C7sus4");
    expect(name([70, 74, 77], -1)).toBe("B♭");
    expect(name([66, 69, 73], 2)).toBe("F♯m");
  });

  it("finds the root of an inversion, and names nothing from two notes", () => {
    expect(name([64, 67, 72])).toBe("C");
    expect(name([60, 67])).toBeNull();
  });
});

describe("readChords", () => {
  it("reads the accompaniment, joining a chord struck again", () => {
    const strike = (notes: number[], start: number) => notes.map((noteNumber) => ({ noteNumber, start, end: start + 2 }));
    const chords = readChords([...strike([60, 64, 67], 0), ...strike([60, 64, 67], 2), ...strike([55, 59, 62], 4)]);

    expect(chords.map((chord) => [chordName(chord, 0), chord.start, chord.end])).toEqual([
      ["C", 0, 4],
      ["G", 4, 6],
    ]);
  });
});

describe("findKey", () => {
  it("tells the relative minor from the major by where the tune ends", () => {
    expect(findKey(tune([[60, 1], [64, 1], [67, 1], [60, 2]]), 0)).toMatchObject({ minor: false, tonic: 0 });
    expect(findKey(tune([[69, 1], [72, 1], [68, 1], [69, 2]]), 0)).toMatchObject({ minor: true, tonic: 9 });
  });

  it("finds the key of a file that does not say it", () => {
    const melody = tune([[62, 1], [64, 1], [66, 1], [67, 1], [69, 1], [71, 1], [73, 1], [74, 2]]);
    expect(findKey(melody)).toMatchObject({ fifths: 2, minor: false, tonic: 2 });
  });
});

describe("estimateChords", () => {
  const four = [{ at: 0, numerator: 4, denominator: 4 }];
  const names = (melody: HarmonyNote[], meters = four) =>
    estimateChords(melody, meters, findKey(melody, 0)).map((chord) => [chordName(chord, 0), chord.start]);

  it("follows the notes of the tune and comes home at the end", () => {
    const melody = tune([
      [60, 1], [64, 1], [67, 2], // ド ミ ソ
      [65, 1], [69, 1], [72, 2], // ファ ラ ド
      [67, 1], [71, 1], [74, 2], // ソ シ レ
      [72, 4], // ド
    ]);
    expect(names(melody)).toEqual([["C", 0], ["F", 4], ["G", 8], ["C", 12]]);
  });

  it("puts the bars after a pickup", () => {
    const melody = tune([
      [67, 1],
      [72, 3], [64, 1],
      [69, 3], [65, 1],
      [71, 3], [67, 1],
      [72, 3],
    ]);
    const chords = names(melody);
    expect(chords.map(([, start]) => start).filter((start) => start !== 0 && start !== 1).every((start) => (Number(start) - 1) % 2 === 0)).toBe(true);
    expect(chords[chords.length - 1][0]).toBe("C");
  });

  it("covers the whole tune without gaps", () => {
    const melody = tune([[60, 3], [62, 3], [67, 3], [60, 3]]);
    const chords = estimateChords(melody, [{ at: 0, numerator: 3, denominator: 4 }], findKey(melody, 0));
    expect(chords[0].start).toBe(0);
    expect(chords[chords.length - 1].end).toBe(12);
    chords.slice(1).forEach((chord, index) => expect(chord.start).toBe(chords[index].end));
  });

  it("gives up on bars no song has, and on an empty tune", () => {
    const melody = tune([[60, 4]]);
    expect(estimateChords(melody, [{ at: 0, numerator: 1, denominator: 128 }], findKey(melody, 0))).toEqual([]);
    expect(estimateChords([], four, findKey([], 0))).toEqual([]);
  });
});

describe("chordLabelsIn", () => {
  const chords = [
    { name: "C", startSec: 0, endSec: 4 },
    { name: "F", startSec: 4, endSec: 6 },
    { name: "G", startSec: 6, endSec: 12 },
  ];

  it("places each chord where it comes in; the one sounding from before waits at the edge", () => {
    expect(chordLabelsIn(chords, 2, 8, 4.5)).toEqual([
      { name: "C", startSec: 0, leftRatio: 0, isActive: false },
      { name: "F", startSec: 4, leftRatio: 1 / 3, isActive: true },
      { name: "G", startSec: 6, leftRatio: 2 / 3, isActive: false },
    ]);
    expect(chordLabelsIn(chords, 6.5, 12.5, 8).map((label) => label.name)).toEqual(["G"]);
  });
});

describe("accompany", () => {
  it("plays the root below and the whole chord above it, softer than the melody", () => {
    const notes = accompany([{ root: 7, quality: "7", start: 0, end: 4 }]); // G7
    expect(notes.map((note) => note.noteNumber)).toEqual([43, 55, 59, 62, 53]);
    expect(notes.every((note) => note.velocity <= 50 && note.startBeat === 0 && note.endBeat < 4)).toBe(true);
  });

  it("strikes a chord again at every bar line it lasts over", () => {
    const melody = tune([[60, 4], [64, 4], [67, 4], [60, 4]]);
    const chords = estimateChords(melody, [{ at: 0, numerator: 4, denominator: 4 }], findKey(melody, 0));
    expect(chords).toHaveLength(1);
    const strikes = [...new Set(accompany(chords).map((note) => note.startBeat))];
    expect(strikes).toEqual([0, 4, 8, 12]);
  });

  it("stays between the lowest string of a bass and the middle of the piano, in every key", () => {
    for (let root = 0; root < 12; root += 1) {
      const [bass, ...chord] = accompany([{ root, quality: "m", start: 0, end: 2 }]).map((note) => note.noteNumber);
      expect(bass % 12).toBe(root);
      expect(bass).toBeGreaterThanOrEqual(41);
      expect(Math.max(...chord)).toBeLessThanOrEqual(63);
      expect(Math.min(...chord)).toBeGreaterThanOrEqual(52);
    }
  });
});

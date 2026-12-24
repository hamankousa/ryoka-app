import {
  HarmonyNote,
  accompany,
  chordLabelsIn,
  chordName,
  estimateChords,
  estimateSongChords,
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

describe("estimateChords for a song of a known year", () => {
  const four = [{ at: 0, numerator: 4, denominator: 4 }];
  const tune = (noteNumbers: number[]) => noteNumbers.map((noteNumber, index) => ({ noteNumber, start: index, end: index + 1 }));
  const names = (noteNumbers: number[], year?: number) => {
    const melody = tune(noteNumbers);
    return estimateChords(melody, four, { fifths: 0, minor: false, tonic: 0 }, year).map((chord) => chordName(chord, 0));
  };

  it("keeps away from the notes an old song does without", () => {
    // la over do: F holds fa, which neither this five-note tune nor its time uses; Am does not
    const five = [60, 64, 67, 64, 69, 72, 69, 72, 67, 64, 62, 67, 60, 60, 60, 60];
    expect(names(five, 1920).filter((name) => name === "F" || name === "G7")).toEqual([]);
    expect(names(five, 1920).slice(-1)).toEqual(["C"]);
    // before 1916 no song was in minor: the minor chords stay away as well
    expect(names(five, 1910).filter((name) => name.endsWith("m"))).toEqual([]);
  });

  it("follows a tune that leaves the key, and goes on to where that chord leads", () => {
    const leaving = [60, 64, 67, 64, 62, 66, 69, 66, 67, 71, 74, 71, 60, 60, 60, 60];
    expect(names(leaving)).not.toContain("D7");
    const chords = names(leaving, 2010);
    expect(chords).toContain("D7");
    expect(chords[chords.indexOf("D7") + 1]).toMatch(/^G/);
  });

  it("never ends on a chord that leads on", () => {
    expect(names([60, 64, 67, 64, 62, 66, 69, 66], 2010).slice(-1)).not.toEqual(["D7"]);
  });

  it("strikes the chords in the same bars as without the year", () => {
    const melody = [{ noteNumber: 67, start: 0, end: 1 }, ...tune([72, 72, 72, 72, 74, 74, 71, 67, 72, 72, 72, 72]).map((note) => ({ ...note, start: note.start + 1, end: note.end + 1 }))];
    const bars = (year?: number) =>
      estimateChords(melody, four, { fifths: 0, minor: false, tonic: 0 }, year).flatMap((chord) => chord.strikes!).filter((beat) => beat % 4 === 1);
    expect(bars(1910)).toEqual(bars());
  });
});

describe("estimateSongChords", () => {
  const three = [{ at: 0, numerator: 3, denominator: 4 }];
  // la la la so la si | do — la | so so so mi so la | so —
  const verse: Array<[number, number]> = [
    [69, 0.75], [69, 0.25], [69, 0.75], [67, 0.25], [69, 0.75], [71, 0.25], [72, 2], [69, 1],
    [67, 0.75], [67, 0.25], [67, 0.75], [69, 0.25], [64, 0.75], [62, 0.25], [60, 3],
  ];
  const higher = verse.map(([noteNumber, length]): [number, number] => [noteNumber + 3, length]);
  const name = (chord: { root: number; quality: string; fifths: number }) => chordName(chord, chord.fifths);

  it("follows a song that changes key: the same line a third higher has the same chords a third higher", () => {
    const melody = tune([...verse, ...higher]);
    const chords = estimateSongChords(melody, three, [{ at: 0, fifths: 0 }, { at: 12, fifths: -3 }], 2010);
    const first = chords.filter((chord) => chord.start < 12);
    const second = chords.filter((chord) => chord.start >= 12);

    expect(second.map(({ root, quality, start, end }) => [root, quality, start - 12, end - 12])).toEqual(
      first.map(({ root, quality, start, end }) => [(root + 3) % 12, quality, start, end]),
    );
    expect(second.flatMap((chord) => chord.strikes)).toEqual(first.flatMap((chord) => chord.strikes!.map((beat) => beat + 12)));
    // spelled with the flats of the new key
    expect(name(first[first.length - 1])).toBe("C");
    expect(name(second[second.length - 1])).toBe("E♭");
  });

  it("is the same as before for a song in one key, also when its signature is written twice", () => {
    const melody = tune([...verse, ...verse]);
    const before = estimateChords(melody, three, findKey(melody, 0), 2010);
    const plain = (signatures: Array<{ at: number; fifths: number }>) =>
      estimateSongChords(melody, three, signatures, 2010).map(({ fifths, ...chord }) => chord);
    expect(plain([{ at: 0, fifths: 0 }])).toEqual(before);
    expect(plain([{ at: 0, fifths: 0 }, { at: 12, fifths: 0 }])).toEqual(before);
    // a key written after the last note changes nothing
    expect(plain([{ at: 0, fifths: 0 }, { at: 24, fifths: 2 }])).toEqual(before);
  });

  it("keeps the meter that is in force where the key changes", () => {
    const melody = tune([...verse, ...higher]);
    const meters = [{ at: 0, numerator: 3, denominator: 4 }, { at: 18, numerator: 3, denominator: 4 }];
    const chords = estimateSongChords(melody, meters, [{ at: 0, fifths: 0 }, { at: 12, fifths: -3 }]);
    expect(chords[chords.length - 1].end).toBe(24);
    chords.slice(1).forEach((chord, index) => expect(chord.start).toBe(chords[index].end));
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

import { NOTE_NAMINGS, letterName, noteName, solfaName } from "../../src/domain/noteNames";

describe("note names", () => {
  it("names the plain notes, whatever the octave", () => {
    expect([60, 62, 64, 65, 67, 69, 71, 72, 48].map((note) => solfaName(note))).toEqual([
      "ド", "レ", "ミ", "ファ", "ソ", "ラ", "シ", "ド", "ド",
    ]);
    expect([60, 62, 64, 65, 67, 69, 71].map((note) => letterName(note))).toEqual(["C", "D", "E", "F", "G", "A", "B"]);
  });

  it("spells accidentals as the key does", () => {
    expect(solfaName(66, 2)).toBe("ファ♯"); // D major
    expect(solfaName(70, -1)).toBe("シ♭"); // F major
    expect(solfaName(61, -1)).toBe("ド♯"); // the raised seventh of D minor
    expect(solfaName(66, -2)).toBe("ファ♯"); // the raised seventh of G minor
    expect(letterName(63, -3)).toBe("E♭");
    expect(letterName(68, 4)).toBe("G♯");
  });

  it("writes them the way the reader has chosen: ドレミ, CDE or ハニホ", () => {
    expect([60, 62, 64, 65, 67, 69, 71].map((note) => noteName(note, 0, "iroha")).join("")).toBe("ハニホヘトイロ");
    expect(NOTE_NAMINGS.map((naming) => noteName(66, 2, naming))).toEqual(["ファ♯", "F♯", "嬰ヘ"]);
    expect(NOTE_NAMINGS.map((naming) => noteName(70, -1, naming))).toEqual(["シ♭", "B♭", "変ロ"]);
  });

  it("has a name for every note in every key, never with two accidentals in the usual ones", () => {
    for (let fifths = -4; fifths <= 4; fifths += 1) {
      for (let note = 0; note < 12; note += 1) {
        expect(solfaName(note, fifths)).toMatch(/^(ド|レ|ミ|ファ|ソ|ラ|シ)[♯♭]?$/);
      }
    }
  });
});

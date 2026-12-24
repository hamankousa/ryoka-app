import { CHORD_VOICES, guitarShape, strum } from "../../src/domain/chordVoice";

const pc = (note: number) => note % 12;
const TONES: Record<string, number[]> = { "": [0, 4, 7], m: [0, 3, 7], "7": [0, 4, 7, 10] };

describe("the chords on a guitar", () => {
  it("uses the shapes a guitarist does", () => {
    expect(guitarShape(0, "")).toEqual([48, 52, 55, 60, 64]); // C: x32010
    expect(guitarShape(7, "")).toEqual([43, 47, 50, 55, 59, 67]); // G: 320003
    expect(guitarShape(5, "")).toEqual([41, 48, 53, 57, 60, 65]); // F: 133211
    expect(guitarShape(11, "m")).toEqual([47, 54, 59, 62, 66]); // Bm: x24432
  });

  it("holds the right notes in every key, the root lowest, within reach of a guitar", () => {
    for (const [quality, intervals] of Object.entries(TONES)) {
      for (let root = 0; root < 12; root += 1) {
        const shape = guitarShape(root, quality);
        expect({ root, quality, lowest: pc(shape[0]) }).toEqual({ root, quality, lowest: root });
        const tones = intervals.map((interval) => (root + interval) % 12);
        expect(shape.map(pc).filter((tone) => !tones.includes(tone))).toEqual([]);
        // the fifth may be left out (C7 is held without it), the other tones make the chord
        expect(tones.filter((tone) => tone !== (root + 7) % 12 && !shape.map(pc).includes(tone))).toEqual([]);
        expect(shape.length).toBeGreaterThanOrEqual(4);
        expect(shape[0]).toBeGreaterThanOrEqual(40);
        expect(shape[shape.length - 1]).toBeLessThanOrEqual(76);
        expect([...shape].sort((a, b) => a - b)).toEqual(shape);
      }
    }
  });

  it("strikes the strings one after another, and lets them ring until the next strike", () => {
    const notes = strum([{ root: 0, quality: "", start: 2, end: 10, strikes: [2, 6] }]);
    const first = notes.filter((note) => note.startBeat < 6);
    expect(first.map((note) => note.noteNumber)).toEqual([48, 52, 55, 60, 64]);
    expect(first[0].startBeat).toBe(2);
    first.slice(1).forEach((note, index) => expect(note.startBeat).toBeGreaterThan(first[index].startBeat));
    expect(first[4].startBeat).toBeLessThan(2.2);
    expect(first.every((note) => note.endBeat > 5.9 && note.endBeat <= 6)).toBe(true);
    expect(notes).toHaveLength(10);
  });

  it("never ends a string before it starts, however short the chord", () => {
    strum([{ root: 7, quality: "7", start: 0, end: 0.1 }]).forEach((note) => expect(note.endBeat).toBeGreaterThan(note.startBeat));
    // a chord it has no shape for is played all the same
    expect(strum([{ root: 7, quality: "sus4", start: 0, end: 4 }]).length).toBeGreaterThanOrEqual(3);
  });

  it("offers the voice of the melody first, as before", () => {
    expect(CHORD_VOICES[0]).toBe("melody");
    expect(CHORD_VOICES).toContain("guitar");
  });
});

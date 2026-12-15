import { hasPercussion, isPercussionNote, melodyNotesOnly, taikoVoice } from "../../src/domain/midiPercussion";

describe("MIDI percussion", () => {
  it("treats General MIDI channel 10 and very low notes as drums", () => {
    expect(isPercussionNote({ channel: 9, noteNumber: 36 })).toBe(true);
    expect(isPercussionNote({ channel: 0, noteNumber: 36 })).toBe(true);
    expect(isPercussionNote({ channel: 0, noteNumber: 51 })).toBe(false); // lowest sung note in the songs
    expect(isPercussionNote({ channel: 1, noteNumber: 64 })).toBe(false);
  });

  it("keeps the drum part out of the singing guide", () => {
    const notes = [
      { channel: 0, noteNumber: 62 },
      { channel: 9, noteNumber: 36 },
      { channel: 0, noteNumber: 64 },
    ];
    expect(melodyNotesOnly(notes).map((note) => note.noteNumber)).toEqual([62, 64]);
    expect(hasPercussion(notes)).toBe(true);
    expect(hasPercussion(melodyNotesOnly(notes))).toBe(false);
  });

  it("makes a falling-pitch hit that gets louder with velocity", () => {
    const soft = taikoVoice(40);
    const hard = taikoVoice(120);
    expect(hard.bodyStartHz).toBeGreaterThan(hard.bodyEndHz);
    expect(hard.bodyPeak).toBeGreaterThan(soft.bodyPeak);
    expect(hard.bodyPeak).toBeLessThanOrEqual(0.55);
  });
});

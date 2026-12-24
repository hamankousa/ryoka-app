import fs from "fs";
import path from "path";

import { MidiEvent, parseMidi, writeMidi } from "midi-file";

import { MidiChord } from "../../src/domain/midiHarmony";
import { songYear } from "../../src/domain/songPeriod";
import { buildMidiSchedule } from "../../src/features/player/midiParser";

/**
 * Checks the chords on every real song file. Runs only when the content repository is at hand:
 *   RYOKA_CONTENT_DIR=../ryoka-content npx jest midiHarmony.songs
 */
const contentDir = process.env.RYOKA_CONTENT_DIR;
function midiFiles(folder: string) {
  const dir = contentDir ? path.resolve(contentDir, folder) : "";
  if (!dir || !fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((name) => /\.midi?$/.test(name))
    .map((name) => ({ name, bytes: new Uint8Array(fs.readFileSync(path.join(dir, name))) }));
}
const scores = midiFiles("audio/piano");
const transcribed = midiFiles("audio/transcribed");

/** The file without its accompaniment: only the track of the sung line keeps its notes. */
function melodyOnly(bytes: Uint8Array) {
  const midi = parseMidi(bytes);
  const isNote = (event: MidiEvent) => event.type === "noteOn" || event.type === "noteOff";
  const line = buildMidiSchedule(bytes)
    .notes.filter((note) => note.sung)
    .sort((a, b) => a.startSec - b.startSec)
    .map((note) => note.noteNumber)
    .join();
  const pitches = (track: MidiEvent[]) =>
    track.flatMap((event) => (event.type === "noteOn" && event.velocity > 0 ? [event.noteNumber] : [])).join();
  const sung = midi.tracks.findIndex((track) => pitches(track) === line);
  const tracks = midi.tracks.map((track, index) => {
    if (index === sung) {
      return track;
    }
    let waiting = 0;
    return track.flatMap((event) => {
      waiting += event.deltaTime;
      if (isNote(event)) {
        return [];
      }
      const kept = { ...event, deltaTime: waiting };
      waiting = 0;
      return [kept];
    });
  });
  return new Uint8Array(writeMidi({ header: midi.header, tracks }));
}

const at = (chords: MidiChord[], sec: number) => chords.find((chord) => chord.startSec <= sec && sec < chord.endSec)?.name;

(scores.length > 0 ? describe : describe.skip)("the chords of the real songs", () => {
  it("gives every piano file chords, in order, and says which ones are a guess", () => {
    const written = scores.filter(({ name, bytes }) => {
      const { harmony, durationSec } = buildMidiSchedule(bytes);
      expect({ name, hasChords: harmony.chords.length > 0 }).toEqual({ name, hasChords: true });
      harmony.chords.forEach((chord, index) => {
        expect(chord.endSec).toBeGreaterThan(chord.startSec);
        expect(chord.startSec).toBeGreaterThanOrEqual(index > 0 ? harmony.chords[index - 1].endSec - 1e-6 : 0);
        expect(chord.startSec).toBeLessThan(durationSec);
      });
      return !harmony.estimated;
    });
    // the files with an accompaniment
    expect(written.length).toBeGreaterThanOrEqual(12);
  });

  it("leaves the written chords alone when the year is known, and gives the others whole songs of chords", () => {
    for (const { name, bytes } of scores) {
      const year = songYear(name.replace(/\.midi?$/, "")) ?? undefined;
      const plain = buildMidiSchedule(bytes).harmony;
      const { harmony } = buildMidiSchedule(bytes, year);
      if (!plain.estimated || year === undefined) {
        expect({ name, harmony }).toEqual({ name, harmony: plain });
        continue;
      }
      harmony.chords.slice(1).forEach((chord, index) => {
        expect(Math.abs(chord.startSec - harmony.chords[index].endSec)).toBeLessThan(0.01);
      });
      expect(harmony.chords[0].startSec).toBe(plain.chords[0].startSec);
      expect(harmony.chords[harmony.chords.length - 1].endSec).toBe(plain.chords[plain.chords.length - 1].endSec);
    }
  });

  it("follows 野性に吠えろ (h22) into its second key, a third higher", () => {
    const h22 = scores.find(({ name }) => name.startsWith("h22."))!;
    const names = buildMidiSchedule(h22.bytes, songYear("h22") ?? undefined).harmony.chords.map((chord) => chord.name);
    expect(names).toEqual(["Am", "C", "G", "Am", "C", "Cm", "E♭", "B♭", "Cm", "E♭"]);
  });

  it.each([
    ["without the year", false],
    ["with the year", true],
  ])("guesses about as well as measured %s: half the time the very chord of the accompaniment", (_, withYear) => {
    const shares: number[] = [];
    for (const { name, bytes } of scores) {
      const real = buildMidiSchedule(bytes);
      if (real.harmony.estimated) {
        continue;
      }
      const guess = buildMidiSchedule(
        melodyOnly(bytes),
        withYear ? (songYear(name.replace(/\.midi?$/, "")) ?? undefined) : undefined,
      ).harmony;
      if (!guess.estimated) {
        continue;
      }
      let same = 0;
      let all = 0;
      for (let sec = 0; sec < real.durationSec; sec += 0.1) {
        const chord = at(real.harmony.chords, sec);
        if (chord) {
          all += 1;
          same += at(guess.chords, sec) === chord ? 1 : 0;
        }
      }
      shares.push(same / all);
    }
    expect(shares.length).toBeGreaterThanOrEqual(8);
    expect(shares.reduce((sum, share) => sum + share, 0) / shares.length).toBeGreaterThan(0.42);
  });
});

(transcribed.length > 0 ? describe : describe.skip)("the melodies made from recordings", () => {
  it("have a key to spell their notes in, and no chords: they have no bars", () => {
    for (const { name, bytes } of transcribed) {
      const { harmony } = buildMidiSchedule(bytes);
      expect({ name, chords: harmony.chords.length }).toEqual({ name, chords: 0 });
      expect(Math.abs(harmony.fifths)).toBeLessThanOrEqual(7);
    }
  });
});

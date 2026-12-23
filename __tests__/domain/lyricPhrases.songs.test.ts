import fs from "fs";
import path from "path";

import { parseMidi } from "midi-file";

import { MAX_PHRASE_CHARS, buildLyricPhrases, joinSyllables } from "../../src/domain/lyricPhrases";
import { cleanLyricSyllable, decodeMidiText } from "../../src/domain/midiLyrics";
import { sungNotesOnly, toPitchGuideNotes } from "../../src/domain/midiPitchGuide";
import { buildMidiSchedule } from "../../src/features/player/midiParser";

/**
 * Checks the words on every real song file. Runs only when the content repository is at hand:
 *   RYOKA_CONTENT_DIR=../ryoka-content npx jest lyricPhrases.songs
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
    .map((name) => path.join(dir, name));
}
const scores = midiFiles("audio/piano");
const transcribed = midiFiles("audio/transcribed");

(scores.length > 0 ? describe : describe.skip)("the words of the real songs", () => {
  it("finds words in every piano file, on the line that is sung, in lines that fit the screen", () => {
    for (const file of scores) {
      const name = path.basename(file);
      const notes = toPitchGuideNotes(buildMidiSchedule(new Uint8Array(fs.readFileSync(file))).notes);
      const sung = sungNotesOnly(notes);
      const phrases = buildLyricPhrases(sung);

      expect({ name, hasWords: phrases.length > 0 }).toEqual({ name, hasWords: true });
      // the words sit on one line of the music, not spread over the accompaniment
      expect({ name, wordsOffTheSungLine: notes.filter((note) => note.lyric && !note.sung).length }).toEqual({
        name,
        wordsOffTheSungLine: 0,
      });
      for (const phrase of phrases) {
        const line = joinSyllables(phrase.syllables);
        const chars = Array.from(line.replace(/[、。，．,.!?！？;；:：\s]/g, "")).length;
        expect({ name, line, fits: chars <= MAX_PHRASE_CHARS }).toEqual({ name, line, fits: true });
        expect(phrase.endSec).toBeGreaterThan(phrase.startSec);
      }
      // every syllable written in the file is shown: none is lost between the file and the lines
      const written = (parseMidi(Buffer.from(fs.readFileSync(file))).tracks as unknown as Array<Array<{ type: string; text?: string }>>)
        .map((track) => track.filter((event) => event.type === "lyrics").map((event) => cleanLyricSyllable(decodeMidiText(event.text ?? ""))).join(""))
        .filter((text) => text.length > 0);
      const shown = phrases.map((phrase) => phrase.syllables.map((syllable) => syllable.text).join("")).join("");
      // (a second track of the same length is another verse under the same notes, and is not shown)
      expect({ name, shownLength: shown.length >= written[0].length }).toEqual({ name, shownLength: true });
      for (let index = 1; index < phrases.length; index += 1) {
        expect(phrases[index].startSec).toBeGreaterThanOrEqual(phrases[index - 1].startSec);
      }
    }
  });

  it("shows the refrain of 永遠の幸, whose words are on a track of their own", () => {
    const file = scores.find((path_) => path.basename(path_) === "a000.midi");
    if (!file) {
      return;
    }
    const notes = toPitchGuideNotes(buildMidiSchedule(new Uint8Array(fs.readFileSync(file))).notes);
    const lines = buildLyricPhrases(sungNotesOnly(notes)).map((phrase) => joinSyllables(phrase.syllables));

    expect(lines.join("")).toContain("いざいざいざ");
  });

  it("finds no words in the melodies transcribed from the recordings", () => {
    for (const file of transcribed) {
      const notes = toPitchGuideNotes(buildMidiSchedule(new Uint8Array(fs.readFileSync(file))).notes);
      expect(buildLyricPhrases(notes)).toEqual([]);
      expect(sungNotesOnly(notes)).toBe(notes);
    }
  });
});

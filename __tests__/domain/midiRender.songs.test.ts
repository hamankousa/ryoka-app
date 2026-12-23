import fs from "fs";
import path from "path";

import { buildMidiSchedule } from "../../src/features/player/midiParser";
import { renderMidiForPlayback } from "../../src/features/player/midiRender";
import { inspectMidiBytes } from "../../src/features/player/midiSafety";

/**
 * Checks every real song file: the piano MIDI made from the scores, and the melodies transcribed
 * from the vocal recordings. Runs only when the content repository is at hand:
 *   RYOKA_CONTENT_DIR=../ryoka-content npx jest midiRender.songs
 */
const contentDir = process.env.RYOKA_CONTENT_DIR;
const files = ["audio/piano", "audio/transcribed"].flatMap((folder) => {
  const dir = contentDir ? path.resolve(contentDir, folder) : "";
  if (!dir || !fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((name) => /\.midi?$/.test(name))
    .map((name) => path.join(dir, name));
});

(files.length > 0 ? describe : describe.skip)("renderMidiForPlayback on the real songs", () => {
  it("keeps every note and its timing when played as written", () => {
    for (const file of files) {
      const name = path.relative(contentDir ?? "", file);
      const source = new Uint8Array(fs.readFileSync(file));
      const before = buildMidiSchedule(source);
      const after = buildMidiSchedule(
        renderMidiForPlayback(source, { tempoRate: 1, program: 0, octaveShift: 0, drumMode: "taiko" }),
      );

      expect({ name, notes: after.notes.length }).toEqual({ name, notes: before.notes.length });
      // the words are for the screen, not for the player: the file that is played has none
      expect(after.notes).toEqual(before.notes.map(({ lyric: _lyric, sung: _sung, ...sound }) => sound));
      expect(Math.abs(after.durationSec - before.durationSec)).toBeLessThan(1e-6);
    }
  });

  it("scales the whole song evenly at other tempos, in every drum mode", () => {
    for (const file of files) {
      const source = new Uint8Array(fs.readFileSync(file));
      const before = buildMidiSchedule(source);
      for (const drumMode of ["taiko", "original", "off"] as const) {
        const after = buildMidiSchedule(
          renderMidiForPlayback(source, { tempoRate: 1.5, program: 80, octaveShift: -1, drumMode }),
        );
        // tempo values are whole microseconds, so allow a tiny rounding drift
        expect(Math.abs(after.durationSec * 1.5 - before.durationSec)).toBeLessThan(0.01);
      }
    }
  });

  it("passes the checks the player makes before it plays a file", () => {
    for (const file of files) {
      const name = path.relative(contentDir ?? "", file);
      const bytes = new Uint8Array(fs.readFileSync(file));
      let problem = "";
      try {
        inspectMidiBytes(bytes);
      } catch (error) {
        problem = String(error);
      }
      expect({ name, problem }).toEqual({ name, problem: "" });
      expect({ name, hasNotes: buildMidiSchedule(bytes).notes.length > 0 }).toEqual({ name, hasNotes: true });
    }
  });
});

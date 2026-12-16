import fs from "fs";
import path from "path";

import { buildMidiSchedule } from "../../src/features/player/midiParser";
import { renderMidiForPlayback } from "../../src/features/player/midiRender";

/**
 * Checks every real song file. Runs only when the content repository is at hand:
 *   RYOKA_CONTENT_DIR=../ryoka-content npx jest midiRender.songs
 */
const contentDir = process.env.RYOKA_CONTENT_DIR;
const pianoDir = contentDir ? path.resolve(contentDir, "audio/piano") : "";
const files =
  pianoDir && fs.existsSync(pianoDir) ? fs.readdirSync(pianoDir).filter((name) => /\.midi?$/.test(name)) : [];

(files.length > 0 ? describe : describe.skip)("renderMidiForPlayback on the real songs", () => {
  it("keeps every note and its timing when played as written", () => {
    for (const name of files) {
      const source = new Uint8Array(fs.readFileSync(path.join(pianoDir, name)));
      const before = buildMidiSchedule(source);
      const after = buildMidiSchedule(
        renderMidiForPlayback(source, { tempoRate: 1, program: 0, octaveShift: 0, drumMode: "taiko" }),
      );

      expect({ name, notes: after.notes.length }).toEqual({ name, notes: before.notes.length });
      expect(after.notes).toEqual(before.notes);
      expect(Math.abs(after.durationSec - before.durationSec)).toBeLessThan(1e-6);
    }
  });

  it("scales the whole song evenly at other tempos, in every drum mode", () => {
    for (const name of files) {
      const source = new Uint8Array(fs.readFileSync(path.join(pianoDir, name)));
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
});

import * as fs from "fs";
import * as path from "path";

import { parseManifest } from "../../src/domain/manifest";
import { expandRuby } from "../../src/domain/searchText";
import { filterSongsByQuery } from "../../src/features/songs/searchSongs";

// The real song list next to this repository (skipped where it is not checked out).
const CONTENT_DIR = process.env.RYOKA_CONTENT_DIR ?? path.join(__dirname, "../../../ryoka-content");
const LIST = path.join(CONTENT_DIR, "manifest.v2.json");
const describeWithSongs = fs.existsSync(LIST) ? describe : describe.skip;

describeWithSongs("searching the real song list", () => {
  const { songs } = parseManifest(JSON.parse(fs.readFileSync(LIST, "utf8")), "https://example.com/");

  it("has the readings of every title", () => {
    for (const song of songs) {
      expect(song.titleRuby?.replace(/\[[^\]]*\]/g, "")).toBe(song.title);
    }
  });

  it("keeps a song in the results at every letter of its title, in every reading", () => {
    for (const song of songs) {
      for (const typed of expandRuby(song.titleRuby ?? "")) {
        for (let length = 1; length <= typed.length; length += 1) {
          const query = typed.slice(0, length);
          if (!filterSongsByQuery(songs, query).includes(song)) {
            throw new Error(`${song.title} is not found with "${query}"`);
          }
        }
      }
    }
  });

  it("answers fast enough to follow the typing", () => {
    const start = Date.now();
    for (const query of ["み", "みや", "みやこ", "みやこぞ", "みやこそ", "しょうわ49", "ない言葉"]) {
      filterSongsByQuery(songs, query);
    }
    expect(Date.now() - start).toBeLessThan(300);
  });
});

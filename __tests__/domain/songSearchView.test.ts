import { SongManifestItem } from "../../src/domain/manifest";
import {
  buildSongSearchView,
  EMPTY_SONG_SEARCH_FILTERS,
  formatDecadeLabel,
  formatYearLabel,
  groupSongsByEra,
  hasActiveSongSearchFilters,
} from "../../src/features/songs/songSearchView";

function song(id: string, extra: Partial<SongManifestItem> = {}): SongManifestItem {
  return {
    id,
    title: id,
    updatedAt: "2026-02-06T00:00:00Z",
    audio: {
      vocalMp3Url: "https://example.com/vocal.mp3",
      pianoMp3Url: "https://example.com/piano.mp3",
      defaultSource: "vocal",
    },
    lyrics: { htmlUrl: "https://example.com/lyrics.html" },
    score: { pdfUrl: "https://example.com/score.pdf" },
    ...extra,
  };
}

// 明治: 15 distinct years (needs the decade step), 大正: 3 years, plus "a" and unknown ids.
const meiji = Array.from({ length: 15 }, (_, index) => song(`m${30 + index}`));
const songs = [...meiji, song("t3"), song("t5", { title: "北嵐" }), song("t12"), song("a1"), song("x9")];

describe("songSearchView", () => {
  it("returns everything with no filters and no year options", () => {
    const view = buildSongSearchView(songs, EMPTY_SONG_SEARCH_FILTERS);
    expect(view.results).toHaveLength(songs.length);
    expect(view.yearKeyOptions).toEqual([]);
    expect(view.requiresDecadeStep).toBe(false);
    expect(view.groups.map((group) => group.key)).toEqual(["m", "t", "a", "other"]);
  });

  it("filters by era and offers its years directly when there are 12 or fewer", () => {
    const view = buildSongSearchView(songs, { ...EMPTY_SONG_SEARCH_FILTERS, era: "t" });
    expect(view.results.map((item) => item.id)).toEqual(["t3", "t5", "t12"]);
    expect(view.requiresDecadeStep).toBe(false);
    expect(view.visibleYearKeyOptions).toEqual(["t3", "t5", "t12"]);
  });

  it("asks for a decade first when an era has many years", () => {
    const view = buildSongSearchView(songs, { ...EMPTY_SONG_SEARCH_FILTERS, era: "m" });
    expect(view.requiresDecadeStep).toBe(true);
    expect(view.decadeOptions).toEqual([21, 31, 41]);
    expect(view.visibleYearKeyOptions).toEqual([]);

    const decade = buildSongSearchView(songs, { ...EMPTY_SONG_SEARCH_FILTERS, era: "m", decade: 41 });
    expect(decade.results.map((item) => item.id)).toEqual(["m41", "m42", "m43", "m44"]);
    expect(decade.visibleYearKeyOptions).toEqual(["m41", "m42", "m43", "m44"]);

    const year = buildSongSearchView(songs, { ...EMPTY_SONG_SEARCH_FILTERS, era: "m", decade: 41, yearKey: "m43" });
    expect(year.results.map((item) => item.id)).toEqual(["m43"]);
  });

  it("combines the keyword with the era filter", () => {
    const view = buildSongSearchView(songs, { ...EMPTY_SONG_SEARCH_FILTERS, era: "t", query: "北嵐" });
    expect(view.results.map((item) => item.id)).toEqual(["t5"]);
  });

  it("ignores a decade or year that does not belong to the chosen era", () => {
    const view = buildSongSearchView(songs, { query: "", era: "t", decade: 41, yearKey: "m43" });
    expect(view.filters.decade).toBeNull();
    expect(view.filters.yearKey).toBeNull();
    expect(view.results).toHaveLength(3);
  });

  it("groups songs by era in era order", () => {
    const groups = groupSongsByEra([song("t3"), song("m30"), song("t5")]);
    expect(groups.map((group) => [group.key, group.label, group.songs.length])).toEqual([
      ["m", "明治", 1],
      ["t", "大正", 2],
    ]);
  });

  it("knows whether any filter is active", () => {
    expect(hasActiveSongSearchFilters(EMPTY_SONG_SEARCH_FILTERS)).toBe(false);
    expect(hasActiveSongSearchFilters({ ...EMPTY_SONG_SEARCH_FILTERS, query: "  " })).toBe(false);
    expect(hasActiveSongSearchFilters({ ...EMPTY_SONG_SEARCH_FILTERS, query: "北" })).toBe(true);
    expect(hasActiveSongSearchFilters({ ...EMPTY_SONG_SEARCH_FILTERS, era: "s" })).toBe(true);
  });

  it("formats plain labels for decade and year chips", () => {
    expect(formatDecadeLabel("s", 21)).toBe("昭和21〜30年");
    expect(formatYearLabel("s23")).toBe("昭和23年");
    expect(formatYearLabel("x")).toBe("x");
  });
});

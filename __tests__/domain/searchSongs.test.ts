import { SongManifestItem } from "../../src/domain/manifest";
import { filterSongsByQuery } from "../../src/features/songs/searchSongs";

function song(partial: Partial<SongManifestItem> & { id: string; title: string }): SongManifestItem {
  return {
    id: partial.id,
    title: partial.title,
    titleRuby: partial.titleRuby,
    searchKana: partial.searchKana,
    yearLabel: partial.yearLabel,
    credits: partial.credits,
    updatedAt: "2026-02-06T00:00:00Z",
    audio: {
      vocalMp3Url: "https://example.com/vocal.mp3",
      pianoMp3Url: "https://example.com/piano.midi",
      defaultSource: "vocal",
    },
    lyrics: { htmlUrl: "https://example.com/lyrics.html" },
    score: { pdfUrl: "https://example.com/score.pdf" },
    tags: partial.tags,
    description: partial.description,
    order: partial.order,
  };
}

describe("filterSongsByQuery", () => {
  const songs: SongManifestItem[] = [
    song({
      id: "m45",
      title: "都ぞ弥生",
      titleRuby: "都[みやこ]ぞ弥生[やよい]",
      searchKana: ["めいじ45ねんりょうか", "よこやま", "あかぎ"],
      yearLabel: "明治四十五年寮歌",
      credits: ["横山芳介君 作歌", "赤木顕次君 作曲"],
    }),
    song({
      id: "a000",
      title: "永遠の幸",
      titleRuby: "永遠[とこしえ|えいえん]の幸[さち]",
      yearLabel: "札幌農学校校歌",
      credits: ["有島武朗君 作歌"],
    }),
    song({
      id: "r06",
      title: "浪の旅路の",
      yearLabel: "令和6年度寮歌",
      credits: ["島圭次郎君 作歌"],
    }),
  ];

  it("returns all songs when query is blank", () => {
    expect(filterSongsByQuery(songs, "").map((item) => item.id)).toEqual(["m45", "a000", "r06"]);
  });

  it("matches by title", () => {
    expect(filterSongsByQuery(songs, "都ぞ").map((item) => item.id)).toEqual(["m45"]);
  });

  it("matches by year label and credits", () => {
    expect(filterSongsByQuery(songs, "校歌").map((item) => item.id)).toEqual(["a000"]);
    expect(filterSongsByQuery(songs, "島圭次郎").map((item) => item.id)).toEqual(["r06"]);
  });

  it("matches by id case-insensitively", () => {
    expect(filterSongsByQuery(songs, "M45").map((item) => item.id)).toEqual(["m45"]);
  });

  const found = (query: string) => filterSongsByQuery(songs, query).map((item) => item.id);

  it.each([
    ["みやこぞ"],
    ["やよい"],
    ["ミヤコ"],
    ["ﾐﾔｺ"],
    ["都ぞやよい"],
    ["みやこぞ弥生"],
    ["よこやま"],
    ["めいじ45"],
    ["明治45"],
    ["明治４５年"],
    ["明治四十五"],
    ["みやこ よこやま"],
    ["都ぞ　弥生"],
  ])("finds 都ぞ弥生 from %s", (query) => {
    expect(found(query)).toEqual(["m45"]);
  });

  it("knows every reading of a word", () => {
    expect(found("とこしえ")).toEqual(["a000"]);
    expect(found("えいえんのさち")).toEqual(["a000"]);
  });

  it("keeps the results while a letter is still being typed", () => {
    expect(found("みやk")).toEqual(["m45"]);
    expect(found("みやｋ")).toEqual(["m45"]);
    expect(found("ｍ")).toEqual(["m45", "a000", "r06"]);
  });

  it("ignores voicing marks and small kana only when nothing matches as typed", () => {
    expect(found("みやこそ")).toEqual(["m45"]);
    const pair = [song({ id: "s01", title: "かき" }), song({ id: "s02", title: "がき" })];
    expect(filterSongsByQuery(pair, "がき").map((item) => item.id)).toEqual(["s02"]);
  });

  it("reads the query as a shortened title when nothing else matches", () => {
    const tomo = song({ id: "s57b", title: "寮友よ永遠に謳歌わん", titleRuby: "寮友[とも|りょうゆう]よ永遠[とわ|えいえん]に謳歌[うた]わん" });
    const list = [...songs, tomo];
    const ids = (query: string) => filterSongsByQuery(list, query).map((item) => item.id);
    expect(ids("ともとわ")).toEqual(["s57b"]);
    expect(ids("都弥生")).toEqual(["m45"]);
    expect(ids("わとも")).toEqual([]);
    expect(ids("ともたなか")).toEqual([]);
  });

  it("needs every word", () => {
    expect(found("みやこ たなか")).toEqual([]);
  });

  it("still works for a list without readings", () => {
    expect(found("浪の旅路")).toEqual(["r06"]);
    expect(found("なみのたびじ")).toEqual([]);
  });
});

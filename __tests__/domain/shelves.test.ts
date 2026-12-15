import { buildEraShelves, resolveSongIds, songCardSubtitle } from "../../src/features/songs/shelves";

const song = (id: string) => ({
  id,
  title: id,
  updatedAt: "2026-01-01T00:00:00Z",
  audio: { vocalMp3Url: "v", pianoMp3Url: "p", defaultSource: "vocal" as const },
  lyrics: { htmlUrl: "l" },
  score: { pdfUrl: "s" },
});

describe("home shelves", () => {
  it("groups songs by era in era order and skips empty eras", () => {
    const shelves = buildEraShelves([song("s5"), song("m45"), song("t2"), song("m40")]);
    expect(shelves.map((shelf) => shelf.era)).toEqual(["m", "t", "s"]);
    expect(shelves[0].songs.map((item) => item.id)).toEqual(["m45", "m40"]);
    expect(shelves[0].title).toMatch(/寮歌$/);
  });

  it("keeps the stored order and drops unknown ids", () => {
    const songs = [song("m45"), song("t2")];
    expect(resolveSongIds(["t2", "x99", "m45"], songs).map((item) => item.id)).toEqual(["t2", "m45"]);
  });

  it("does not repeat the title under a card", () => {
    expect(songCardSubtitle({ ...song("a029"), title: "ヨットマンの歌", yearLabel: "ヨットマンの歌", credits: ["誰某君 作歌"] })).toBe("誰某君 作歌");
    expect(songCardSubtitle({ ...song("m45"), yearLabel: "明治四十五年寮歌" })).toBe("明治四十五年寮歌");
  });
});

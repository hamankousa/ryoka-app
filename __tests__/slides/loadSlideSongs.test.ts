import { Manifest } from "../../src/domain/manifest";
import { loadSlideSongs, parseSlideSongIds } from "../../src/features/slides/loadSlideSongs";

function song(id: string, title: string) {
  return {
    id,
    title,
    yearLabel: "明治四十五年寮歌",
    credits: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
    audio: { vocalMp3Url: `audio/vocal/${id}.mp3`, pianoMp3Url: `audio/piano/${id}.midi`, defaultSource: "vocal" as const },
    lyrics: { htmlUrl: `https://example.test/lyrics/${id}.html` },
    score: { pdfUrl: `score/${id}.pdf` },
  };
}

const manifest = { version: "test", songs: [song("m45", "都ぞ弥生"), song("m40", "一帯ゆるき")] } as unknown as Manifest;

describe("parseSlideSongIds", () => {
  it("splits a comma separated list", () => {
    expect(parseSlideSongIds("m45, m40,,")).toEqual(["m45", "m40"]);
    expect(parseSlideSongIds(["m45", "m40"])).toEqual(["m45", "m40"]);
    expect(parseSlideSongIds(undefined)).toEqual([]);
  });
});

describe("loadSlideSongs", () => {
  it("keeps the requested order, skips unknown ids and splits the lyrics", async () => {
    const repo = { getManifest: async () => manifest, cacheKey: "slides-test-1" };
    const fetchText = jest.fn(async (url: string) =>
      url.endsWith("m40.html")
        ? `<section class="verse"><h2 class="verse-label">1.</h2><p class="lyric-line">一帯ゆるき</p></section>`
        : "",
    );
    const result = await loadSlideSongs(repo, ["m40", "zz", "m45"], fetchText);
    expect(result.map((item) => item.song.id)).toEqual(["m40", "m45"]);
    expect(result[0].verses).toEqual([{ label: "1番", lines: ["一帯ゆるき"] }]);
    expect(result[1].verses).toEqual([]);
  });

  it("keeps a song whose lyrics fail to load, without verses", async () => {
    const repo = { getManifest: async () => manifest, cacheKey: "slides-test-2" };
    const result = await loadSlideSongs(repo, ["m45"], async () => {
      throw new Error("offline");
    });
    expect(result).toEqual([{ song: expect.objectContaining({ id: "m45" }), verses: [] }]);
  });
});

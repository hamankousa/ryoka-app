import { SongManifestItem } from "../../src/domain/manifest";
import {
  chooseScoreDisplay,
  resolveScorePages,
  resolveScoreSource,
} from "../../src/features/score/resolveScoreSource";

function song(id: string): SongManifestItem {
  return {
    id,
    title: id,
    updatedAt: "2026-02-06T00:00:00Z",
    audio: {
      vocalMp3Url: `https://example.com/vocal/${id}.mp3`,
      pianoMp3Url: `https://example.com/piano/${id}.mp3`,
      defaultSource: "vocal",
    },
    lyrics: { htmlUrl: `https://example.com/lyrics/${id}.html` },
    score: { pdfUrl: `https://example.com/score/${id}.pdf` },
  };
}

describe("resolveScoreSource", () => {
  it("prefers offline pdf path", () => {
    const result = resolveScoreSource(song("m45"), {
      songId: "m45",
      scorePath: "file:///offline/score/m45.pdf",
    });
    expect(result).toBe("file:///offline/score/m45.pdf");
  });

  it("falls back to remote pdf url", () => {
    const result = resolveScoreSource(song("m46"));
    expect(result).toBe("https://example.com/score/m46.pdf");
  });
});

describe("resolveScorePages", () => {
  const withImages = (id: string): SongManifestItem => ({
    ...song(id),
    score: {
      pdfUrl: `https://example.com/score/${id}.pdf`,
      imageUrls: [`https://example.com/score/img/${id}-1.png`, `https://example.com/score/img/${id}-2.png`],
    },
  });

  it("uses the saved page images of a downloaded song", () => {
    const saved = ["file:///offline/score/m45-p1.png", "file:///offline/score/m45-p2.png"];
    expect(resolveScorePages(withImages("m45"), { songId: "m45", scoreImagePaths: saved })).toEqual(saved);
  });

  it("uses the online images when the download has none (saved before images were kept)", () => {
    expect(resolveScorePages(withImages("m45"), { songId: "m45" })).toEqual([
      "https://example.com/score/img/m45-1.png",
      "https://example.com/score/img/m45-2.png",
    ]);
  });

  it("uses the online images when the saved set does not match the pages", () => {
    const result = resolveScorePages(withImages("m45"), { songId: "m45", scoreImagePaths: ["file:///x.png"] });
    expect(result).toHaveLength(2);
    expect(result[0]).toMatch(/^https:/);
  });

  it("ignores another song's download", () => {
    const result = resolveScorePages(withImages("m45"), { songId: "m46", scoreImagePaths: ["a", "b"] });
    expect(result[0]).toMatch(/^https:/);
  });

  it("is empty for a song without page images", () => {
    expect(resolveScorePages(song("m45"))).toEqual([]);
  });
});

describe("songs without a score", () => {
  it("has no PDF to show, even with a saved file left over", () => {
    const current = { ...song("r03"), score: {} };
    expect(resolveScoreSource(current, { songId: "r03", scorePath: "file:///offline/score/r03.pdf" })).toBeUndefined();
    expect(resolveScorePages(current)).toEqual([]);
  });
});

describe("chooseScoreDisplay", () => {
  const withPages = { ...song("m45"), score: { pdfUrl: "https://example.com/s.pdf", imageUrls: ["https://example.com/1.png"] } };
  const pdfOnly = song("m46");
  const imagesOnly = { ...song("m47"), score: { imageUrls: ["https://example.com/1.png"] } };
  const none = { ...song("r03"), score: {} };

  it("draws page images on phones, and the PDF in the browser", () => {
    expect(chooseScoreDisplay(withPages, { platformOs: "android", pageCount: 1 })).toBe("pages");
    expect(chooseScoreDisplay(withPages, { platformOs: "ios", pageCount: 1 })).toBe("pages");
    expect(chooseScoreDisplay(withPages, { platformOs: "web", pageCount: 1 })).toBe("pdf");
    expect(chooseScoreDisplay(imagesOnly, { platformOs: "web", pageCount: 1 })).toBe("pages");
  });

  it("never needs an outside viewer: Android without page images opens the browser", () => {
    expect(chooseScoreDisplay(pdfOnly, { platformOs: "android", pageCount: 0 })).toBe("browser");
    expect(chooseScoreDisplay(pdfOnly, { platformOs: "ios", pageCount: 0 })).toBe("pdf");
  });

  it("says when there is no score", () => {
    expect(chooseScoreDisplay(none, { platformOs: "android", pageCount: 0 })).toBe("none");
    expect(chooseScoreDisplay(none, { platformOs: "web", pageCount: 0 })).toBe("none");
  });
});


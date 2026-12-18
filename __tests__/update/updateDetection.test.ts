import { SongManifestItem } from "../../src/domain/manifest";
import { OfflineEntry } from "../../src/features/offline/offlineRepo";
import { hasSongUpdate } from "../../src/features/download/updateDetection";

function song(overrides?: Partial<SongManifestItem>): SongManifestItem {
  return {
    id: "m45",
    title: "都ぞ弥生",
    updatedAt: "2026-02-06T00:00:00Z",
    audio: {
      vocalMp3Url: "v",
      pianoMp3Url: "p",
      defaultSource: "vocal",
      vocalSizeBytes: 100,
      vocalSha256: "audio-hash",
    },
    lyrics: {
      htmlUrl: "l",
      sizeBytes: 10,
      sha256: "lyrics-hash",
    },
    score: {
      pdfUrl: "s",
      sizeBytes: 20,
      sha256: "score-hash",
    },
    ...overrides,
  };
}

function entry(overrides?: Partial<OfflineEntry>): OfflineEntry {
  return {
    songId: "m45",
    updatedAt: "2026-02-06T00:00:00Z",
    downloadedAt: "2026-02-06T01:00:00Z",
    files: {
      vocalAudioPath: "v",
      pianoAudioPath: "p",
      lyricsPath: "l",
      scorePath: "s",
    },
    sizes: {
      vocal: 100,
      lyrics: 10,
      score: 20,
    },
    hashes: {
      vocal: "audio-hash",
      lyrics: "lyrics-hash",
      score: "score-hash",
    },
    ...overrides,
  };
}

describe("hasSongUpdate", () => {
  it("detects update by newer updatedAt", () => {
    const target = song({ updatedAt: "2026-02-07T00:00:00Z" });
    expect(hasSongUpdate(target, entry())).toBe(true);
  });

  it("detects update by hash mismatch", () => {
    const target = song({
      lyrics: { htmlUrl: "l", sha256: "new-lyrics-hash" },
    });
    expect(hasSongUpdate(target, entry())).toBe(true);
  });

  it("detects update by size mismatch", () => {
    const target = song({
      score: { pdfUrl: "s", sizeBytes: 99 },
    });
    expect(hasSongUpdate(target, entry())).toBe(true);
  });

  it("treats a save without the score page images as needing an update", () => {
    const target = song({ score: { pdfUrl: "s", sizeBytes: 20, sha256: "score-hash", imageUrls: ["p1.png", "p2.png"] } });
    expect(hasSongUpdate(target, entry())).toBe(true);
    const saved = entry();
    expect(
      hasSongUpdate(target, { ...saved, files: { ...saved.files, scoreImagePaths: ["/s/m45-p1.png", "/s/m45-p2.png"] } })
    ).toBe(false);
  });

  it("returns false when metadata and updatedAt match", () => {
    expect(hasSongUpdate(song(), entry())).toBe(false);
  });

  it("returns false when metadata missing", () => {
    const target = song({
      lyrics: { htmlUrl: "l" },
      score: { pdfUrl: "s" },
      audio: {
        vocalMp3Url: "v",
        pianoMp3Url: "p",
        defaultSource: "vocal",
      },
    });
    const base = entry({ sizes: undefined, hashes: undefined });
    expect(hasSongUpdate(target, base)).toBe(false);
  });

  it("compares the piano part too, now that the list gives its size and hash", () => {
    const base = song();
    const target = song({ audio: { ...base.audio, pianoSizeBytes: 30, pianoSha256: "piano-hash" } });
    expect(hasSongUpdate(target, entry({ sizes: { vocal: 100, piano: 30, lyrics: 10, score: 20 } }))).toBe(false);
    expect(hasSongUpdate(target, entry({ sizes: { vocal: 100, piano: 31, lyrics: 10, score: 20 } }))).toBe(true);
    expect(hasSongUpdate(target, entry({ hashes: { vocal: "audio-hash", piano: "old-piano" } }))).toBe(true);
  });

  it("does not report an update for songs saved before the list had hashes, when their sizes match", () => {
    const base = song();
    const target = song({ audio: { ...base.audio, pianoSizeBytes: 30, pianoSha256: "piano-hash" } });
    expect(hasSongUpdate(target, entry({ hashes: undefined, sizes: { vocal: 100, piano: 30, lyrics: 10, score: 20 } }))).toBe(false);
  });

  it("counts a different hash as an update only when both the song list and the saved entry have one", () => {
    // both: a different file
    expect(hasSongUpdate(song({ lyrics: { htmlUrl: "l", sizeBytes: 10, sha256: "new" } }), entry())).toBe(true);
    // only the song list has hashes (saved before they were listed): not an update by itself
    expect(hasSongUpdate(song({ lyrics: { htmlUrl: "l", sizeBytes: 10, sha256: "new" } }), entry({ hashes: undefined }))).toBe(false);
    // only the saved entry has one
    expect(hasSongUpdate(song({ lyrics: { htmlUrl: "l", sizeBytes: 10 } }), entry({ hashes: { lyrics: "old" } }))).toBe(false);
  });
});


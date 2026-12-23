import {
  getAvailableAudioSources,
  hasAudioSource,
  hasScore,
  ManifestFormatError,
  parseManifest,
  resolveContentUrl,
} from "../../src/domain/manifest";

describe("parseManifest", () => {
  it("resolves relative URLs with base URL", () => {
    const manifest = parseManifest(
      {
        version: "2026-02-06",
        songs: [
          {
            id: "m45",
            title: "都ぞ弥生",
            updatedAt: "2026-02-06T00:00:00Z",
            audio: {
              vocalMp3Url: "audio/vocal/m45.mp3",
              pianoMp3Url: "audio/piano/m45.mp3",
              vocalAlternates: [
                {
                  id: "guitar",
                  label: "ギター",
                  mp3Url: "audio/vocal/m45__alt_guitar.mp3",
                },
              ],
              defaultSource: "vocal",
            },
            lyrics: { htmlUrl: "lyrics/m45.html" },
            score: { pdfUrl: "score/m45.pdf", imageUrls: ["score/img/m45-1.png"] },
          },
        ],
      },
      "https://example.com/content/"
    );

    expect(manifest.songs[0].audio.vocalMp3Url).toBe(
      "https://example.com/content/audio/vocal/m45.mp3"
    );
    expect(manifest.songs[0].lyrics.htmlUrl).toBe(
      "https://example.com/content/lyrics/m45.html"
    );
    expect(manifest.songs[0].audio.vocalAlternates?.[0].mp3Url).toBe(
      "https://example.com/content/audio/vocal/m45__alt_guitar.mp3"
    );
    expect(manifest.songs[0].score.imageUrls).toEqual(["https://example.com/content/score/img/m45-1.png"]);
  });

  it("supports legacy mp3Url schema", () => {
    const manifest = parseManifest(
      {
        version: "2026-02-06",
        songs: [
          {
            id: "legacy",
            title: "Legacy",
            updatedAt: "2026-02-06T00:00:00Z",
            audio: {
              mp3Url: "audio/legacy.mp3",
            },
            lyrics: { htmlUrl: "lyrics/legacy.html" },
            score: { pdfUrl: "score/legacy.pdf" },
          },
        ],
      },
      "https://example.com/"
    );

    expect(manifest.songs[0].audio.vocalMp3Url).toBe(
      "https://example.com/audio/legacy.mp3"
    );
    expect(manifest.songs[0].audio.defaultSource).toBe("vocal");
  });

  it("reads the legacy whole-audio size and hash as the vocal file's", () => {
    const manifest = parseManifest(
      {
        version: "1",
        songs: [
          {
            id: "m45",
            title: "都ぞ弥生",
            updatedAt: "2026-02-06T00:00:00Z",
            audio: { vocalMp3Url: "v.mp3", pianoMp3Url: "p.midi", sizeBytes: 10, sha256: "A".repeat(64) },
            lyrics: { htmlUrl: "l.html" },
            score: { pdfUrl: "s.pdf" },
          },
        ],
      },
      "https://example.com/"
    );
    expect(manifest.songs[0].audio).toEqual(
      expect.objectContaining({ vocalSizeBytes: 10, vocalSha256: "a".repeat(64) })
    );
    expect(manifest.songs[0].audio.pianoSizeBytes).toBeUndefined();
  });
});

const BASE = "https://ryoka-content.pages.dev/";
const HASH = (char: string) => char.repeat(64);

function v2Song(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `曲${id}`,
    updatedAt: "2026-02-16T14:33:00.034Z",
    audio: {
      vocalMp3Url: `audio/vocal/${id}.mp3`,
      vocalSizeBytes: 100,
      vocalSha256: HASH("a"),
      pianoMp3Url: `audio/piano/${id}.midi`,
      pianoSizeBytes: 20,
      pianoSha256: HASH("b"),
      defaultSource: "vocal",
    },
    lyrics: { htmlUrl: `lyrics/${id}.html`, sizeBytes: 30, sha256: HASH("c") },
    score: {
      pdfUrl: `score/${id}.pdf`,
      sizeBytes: 40,
      sha256: HASH("d"),
      imageUrls: [`score/img/${id}-1.png`, `score/img/${id}-2.png`],
      imageSizeBytes: [50, 60],
      imageSha256: [HASH("e"), HASH("f")],
    },
    ...overrides,
  };
}

describe("parseManifest (manifest.v2.json)", () => {
  it("keeps the size and hash of every file", () => {
    const [song] = parseManifest({ version: "2026-12-18", songs: [v2Song("m40")] }, BASE).songs;
    expect(song.audio).toEqual({
      vocalMp3Url: `${BASE}audio/vocal/m40.mp3`,
      vocalSizeBytes: 100,
      vocalSha256: HASH("a"),
      pianoMp3Url: `${BASE}audio/piano/m40.midi`,
      pianoSizeBytes: 20,
      pianoSha256: HASH("b"),
      defaultSource: "vocal",
    });
    expect(song.lyrics).toEqual({ htmlUrl: `${BASE}lyrics/m40.html`, sizeBytes: 30, sha256: HASH("c") });
    expect(song.score).toEqual({
      pdfUrl: `${BASE}score/m40.pdf`,
      sizeBytes: 40,
      sha256: HASH("d"),
      imageUrls: [`${BASE}score/img/m40-1.png`, `${BASE}score/img/m40-2.png`],
      imageSizeBytes: [50, 60],
      imageSha256: [HASH("e"), HASH("f")],
    });
  });

  it("accepts songs without a vocal, a piano part or a score", () => {
    const manifest = parseManifest(
      {
        version: "2026-12-18",
        songs: [
          v2Song("h26", {
            audio: { pianoMp3Url: "audio/piano/h26.midi", pianoSizeBytes: 9, defaultSource: "vocal" },
          }),
          v2Song("r03", { audio: {}, score: {} }),
          { ...v2Song("a010"), audio: undefined, score: undefined },
        ],
      },
      BASE
    );

    const [h26, r03, a010] = manifest.songs;
    expect(h26.audio.vocalMp3Url).toBeUndefined();
    expect(h26.audio.defaultSource).toBe("piano");
    expect(getAvailableAudioSources(h26)).toEqual(["piano"]);
    expect(hasAudioSource(h26, "vocal")).toBe(false);
    expect(hasScore(h26)).toBe(true);

    expect(getAvailableAudioSources(r03)).toEqual([]);
    expect(hasScore(r03)).toBe(false);
    expect(r03.score).toEqual({});
    expect(getAvailableAudioSources(a010)).toEqual([]);
    expect(hasScore(a010)).toBe(false);
  });

  it("leaves out only the broken song, not the whole list", () => {
    const manifest = parseManifest(
      {
        version: "2026-12-18",
        songs: [
          v2Song("m40"),
          { ...v2Song("m41"), title: "" },
          { ...v2Song("m42"), lyrics: undefined },
          v2Song("m43", { audio: { vocalMp3Url: "v.mp3", vocalSha256: "not-a-hash" } }),
          "not a song",
          v2Song("../etc"),
          v2Song("m40", { title: "二つ目" }),
          v2Song("m44"),
        ],
      },
      BASE
    );
    expect(manifest.songs.map((song) => song.id)).toEqual(["m40", "m44"]);
    expect(manifest.songs[0].title).toBe("曲m40");
  });

  it("fails when the list is not a list, or when none of its songs can be used", () => {
    expect(() => parseManifest({ songs: [] }, BASE)).toThrow(ManifestFormatError);
    expect(() => parseManifest({ version: "1", songs: [{ id: "x" }] }, BASE)).toThrow(ManifestFormatError);
    expect(parseManifest({ version: "1", songs: [] }, BASE).songs).toEqual([]);
  });

  it("drops entries that point away from the content host", () => {
    const manifest = parseManifest(
      {
        version: "1",
        songs: [
          v2Song("m40", {
            audio: {
              vocalMp3Url: "javascript:alert(1)",
              pianoMp3Url: "https://evil.example.com/p.midi",
              vocalAlternates: [
                { id: "ok", label: "ギター", mp3Url: "audio/vocal/m40__alt_ok.mp3" },
                { id: "bad", label: "悪", mp3Url: "data:audio/mp3;base64,AAAA" },
              ],
            },
            score: {
              pdfUrl: "http://ryoka-content.pages.dev/score/m40.pdf",
              imageUrls: ["score/img/m40-1.png", "//evil.example.com/2.png"],
            },
          }),
          v2Song("m41", { lyrics: { htmlUrl: "file:///etc/passwd" } }),
          v2Song("m42", { lyrics: { htmlUrl: "intent://scan#Intent;end" } }),
        ],
      },
      BASE
    );

    expect(manifest.songs.map((song) => song.id)).toEqual(["m40"]);
    const [song] = manifest.songs;
    expect(song.audio.vocalMp3Url).toBeUndefined();
    expect(song.audio.pianoMp3Url).toBeUndefined();
    expect(song.audio.vocalAlternates).toEqual([
      { id: "ok", label: "ギター", mp3Url: `${BASE}audio/vocal/m40__alt_ok.mp3` },
    ]);
    // http on an https host is another origin; one bad page drops the page images.
    expect(song.score).toEqual({});
  });

  it("parses the list it produced again to the same list (saved copies are checked again)", () => {
    const first = parseManifest({ version: "1", songs: [v2Song("m40"), v2Song("h26", { score: {} })] }, BASE);
    const again = parseManifest(JSON.parse(JSON.stringify(first)), BASE);
    expect(again).toEqual(first);
  });
});

describe("resolveContentUrl", () => {
  it("resolves paths against the list's folder and host", () => {
    expect(resolveContentUrl("https://example.com/content/", "audio/a.mp3")).toBe(
      "https://example.com/content/audio/a.mp3"
    );
    expect(resolveContentUrl("https://example.com/content/", "/top.mp3")).toBe("https://example.com/top.mp3");
    expect(resolveContentUrl("https://example.com/content/", "./a/../b/c.mp3?x=1#y")).toBe(
      "https://example.com/content/b/c.mp3?x=1#y"
    );
    expect(resolveContentUrl("https://example.com/content/", "../../../../a.mp3")).toBe("https://example.com/a.mp3");
    expect(resolveContentUrl("http://localhost:8787/ryoka-content/", "lyrics/m40.html")).toBe(
      "http://localhost:8787/ryoka-content/lyrics/m40.html"
    );
  });

  it("accepts absolute URLs on the same scheme and host only", () => {
    expect(resolveContentUrl(BASE, "https://RYOKA-content.pages.dev/a.mp3")).toBe(`${BASE}a.mp3`);
    for (const bad of [
      "http://ryoka-content.pages.dev/a.mp3",
      "https://ryoka-content.pages.dev.evil.com/a.mp3",
      "https://ryoka-content.pages.dev:8443/a.mp3",
      "https://user@ryoka-content.pages.dev/a.mp3",
      "https://evil.com/a.mp3",
      "//evil.com/a.mp3",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>",
      "file:///etc/passwd",
      "intent://x#Intent;end",
      "blob:https://ryoka-content.pages.dev/x",
      "a b.mp3",
      "a\\b.mp3",
      "",
    ]) {
      expect([bad, resolveContentUrl(BASE, bad)]).toEqual([bad, null]);
    }
  });
});


describe("parseManifest (the melody transcribed from the vocal recording)", () => {
  const withTranscribed = (extra: Record<string, unknown> = {}) =>
    v2Song("m45", {
      audio: {
        ...v2Song("m45").audio,
        transcribedMidiUrl: "audio/transcribed/m45.midi",
        transcribedSizeBytes: 15,
        transcribedSha256: HASH("9"),
        transcribedConfidence: "medium",
        ...extra,
      },
    });

  it("reads its URL, size, hash and how sure it is", () => {
    const [song] = parseManifest({ version: "2026-12-23", songs: [withTranscribed()] }, BASE).songs;
    expect(song.audio).toEqual(
      expect.objectContaining({
        transcribedMidiUrl: `${BASE}audio/transcribed/m45.midi`,
        transcribedSizeBytes: 15,
        transcribedSha256: HASH("9"),
        transcribedConfidence: "medium",
      })
    );
    expect(hasAudioSource(song, "transcribed")).toBe(true);
    expect(getAvailableAudioSources(song)).toEqual(["vocal", "piano", "transcribed"]);
  });

  it("is a source of its own: a song without it has only the other two", () => {
    const [song] = parseManifest({ version: "2026-12-23", songs: [v2Song("m40")] }, BASE).songs;
    expect(song.audio.transcribedMidiUrl).toBeUndefined();
    expect(hasAudioSource(song, "transcribed")).toBe(false);
    expect(getAvailableAudioSources(song)).toEqual(["vocal", "piano"]);
  });

  it("is never the source a song starts with", () => {
    const [song] = parseManifest(
      { version: "2026-12-23", songs: [withTranscribed({ defaultSource: "transcribed" })] },
      BASE
    ).songs;
    // an unknown default source does not lose the song, and the uncertain melody is not the default
    expect(song).toBeDefined();
    expect(song.audio.defaultSource).toBe("vocal");
  });

  it("drops only the melody when it points away from the content host", () => {
    const [song] = parseManifest(
      { version: "2026-12-23", songs: [withTranscribed({ transcribedMidiUrl: "https://evil.com/x.midi" })] },
      BASE
    ).songs;
    expect(song.audio.transcribedMidiUrl).toBeUndefined();
    expect(song.audio.transcribedSizeBytes).toBeUndefined();
    expect(song.audio.transcribedConfidence).toBeUndefined();
    expect(song.audio.vocalMp3Url).toBe(`${BASE}audio/vocal/m45.mp3`);
  });

  it("keeps the song when the list says how sure it is in a word this app does not know", () => {
    const [song] = parseManifest(
      { version: "2026-12-23", songs: [withTranscribed({ transcribedConfidence: "very-high" })] },
      BASE
    ).songs;
    expect(song.audio.transcribedMidiUrl).toBe(`${BASE}audio/transcribed/m45.midi`);
    expect(song.audio.transcribedConfidence).toBeUndefined();
  });

  it("keeps the song, without the melody, when one of the melody's own fields is broken", () => {
    for (const broken of [
      { transcribedMidiUrl: null },
      { transcribedMidiUrl: "" },
      { transcribedMidiUrl: 5 },
    ]) {
      const manifest = parseManifest({ version: "2026-12-23", songs: [withTranscribed(broken)] }, BASE);
      const song = manifest.songs[0];
      expect([broken, song?.id]).toEqual([broken, "m45"]);
      expect(song.audio.vocalMp3Url).toBe(`${BASE}audio/vocal/m45.mp3`);
      expect(hasAudioSource(song, "transcribed")).toBe(false);
      expect(song.audio.transcribedSizeBytes).toBeUndefined();
      expect(song.audio.transcribedConfidence).toBeUndefined();
    }
    // a broken size or hash only loses that number: the melody is played, never saved
    for (const broken of [{ transcribedSizeBytes: 0 }, { transcribedSizeBytes: "15" }, { transcribedSha256: "abc" }]) {
      const manifest = parseManifest({ version: "2026-12-23", songs: [withTranscribed(broken)] }, BASE);
      const song = manifest.songs[0];
      expect([broken, song?.id]).toEqual([broken, "m45"]);
      expect(song.audio.vocalMp3Url).toBe(`${BASE}audio/vocal/m45.mp3`);
      expect(song.audio.transcribedMidiUrl).toBe(`${BASE}audio/transcribed/m45.midi`);
    }
  });

  it("takes the melody only as a MIDI file (the player picks its engine by the file's ending)", () => {
    for (const url of ["audio/transcribed/m45.mp3", "audio/transcribed/m45", "audio/transcribed/m45.midi.txt"]) {
      const manifest = parseManifest({ version: "2026-12-23", songs: [withTranscribed({ transcribedMidiUrl: url })] }, BASE);
      expect([url, manifest.songs[0]?.id]).toEqual([url, "m45"]);
      expect([url, hasAudioSource(manifest.songs[0], "transcribed")]).toEqual([url, false]);
    }
    const mid = parseManifest(
      { version: "2026-12-23", songs: [withTranscribed({ transcribedMidiUrl: "audio/transcribed/m45.MID" })] },
      BASE,
    );
    expect(hasAudioSource(mid.songs[0], "transcribed")).toBe(true);
  });
});

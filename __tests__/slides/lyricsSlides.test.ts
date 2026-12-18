import {
  buildSlideDeck,
  estimateSlideFontSize,
  formatVerseLabel,
  parseLyricsVerses,
  sanitizeSlideLine,
  slideKeyAction,
  slideTextLength,
  stepSlide,
  verseSlideIndex,
} from "../../src/domain/lyricsSlides";

const SAMPLE = `<!doctype html><html><head><style>.x{}</style></head><body>
<article class="song-lyrics" data-format-version="2">
  <header class="song-header"><h1 class="song-title">都ぞ弥生</h1></header>
  <section class="song-body" data-role="lyricsBody">
    <section class="verse" data-verse="1">
      <h2 class="verse-label">1.</h2>
      <p class="lyric-line"><ruby><rb>都</rb><rp>(</rp><rt>みやこ</rt><rp>)</rp></ruby>ぞ<ruby><rb>弥生</rb><rp>(</rp><rt>やよい</rt><rp>)</rp></ruby>の</p>
      <p class="lyric-line">雲<span style="color:red">紫</span>に</p>
    </section>
    <section class="verse" data-verse="2">
      <h2 class="verse-label">2.</h2>
      <p class="lyric-line">豊かに稔れる</p>
    </section>
  </section>
</article></body></html>`;

describe("parseLyricsVerses", () => {
  it("splits the lyrics into verses with their lines", () => {
    const verses = parseLyricsVerses(SAMPLE);
    expect(verses).toHaveLength(2);
    expect(verses[0].label).toBe("1番");
    expect(verses[0].lines).toEqual([
      "<ruby><rb>都</rb><rp>(</rp><rt>みやこ</rt><rp>)</rp></ruby>ぞ<ruby><rb>弥生</rb><rp>(</rp><rt>やよい</rt><rp>)</rp></ruby>の",
      "雲紫に",
    ]);
    expect(verses[1]).toEqual({ label: "2番", lines: ["豊かに稔れる"] });
  });

  it("treats lyrics without verse sections as one verse", () => {
    const verses = parseLyricsVerses(`<p class="lyric-line">一行目</p><p class="lyric-line">二行目</p>`);
    expect(verses).toEqual([{ label: "", lines: ["一行目", "二行目"] }]);
  });

  it("drops verses that have no lines and returns nothing for empty input", () => {
    expect(parseLyricsVerses(`<section class="verse"><h2 class="verse-label">1.</h2></section>`)).toEqual([]);
    expect(parseLyricsVerses("")).toEqual([]);
  });
});

describe("formatVerseLabel", () => {
  it("turns numbers into 〜番 and keeps other headings", () => {
    expect(formatVerseLabel("1.")).toBe("1番");
    expect(formatVerseLabel("10")).toBe("10番");
    expect(formatVerseLabel("詩.")).toBe("詩");
    expect(formatVerseLabel("")).toBe("");
  });

  it("turns the 'word ( reading )' form into ruby", () => {
    expect(formatVerseLabel("春 ( はる ) の 光 ( ひかり )")).toBe(
      "<ruby><rb>春</rb><rp>(</rp><rt>はる</rt><rp>)</rp></ruby>の<ruby><rb>光</rb><rp>(</rp><rt>ひかり</rt><rp>)</rp></ruby>",
    );
  });
});

describe("sanitizeSlideLine", () => {
  it("keeps only ruby markup and drops attributes and other tags", () => {
    expect(sanitizeSlideLine(`<ruby class="a"><rb>都</rb><rt>みやこ</rt></ruby><script>x()</script><b onclick="x">ぞ</b>`)).toBe(
      "<ruby><rb>都</rb><rt>みやこ</rt></ruby>ぞ",
    );
  });

  it("collapses whitespace", () => {
    expect(sanitizeSlideLine("  一\n   二  ")).toBe("一 二");
  });
});

describe("slideTextLength", () => {
  it("counts the visible characters without readings", () => {
    expect(slideTextLength("<ruby><rb>都</rb><rp>(</rp><rt>みやこ</rt><rp>)</rp></ruby>ぞ弥生")).toBe(4);
  });

  it("counts entities as one character", () => {
    expect(slideTextLength("A&amp;B")).toBe(3);
  });
});

describe("buildSlideDeck", () => {
  it("makes a title slide and then one slide per verse, song after song", () => {
    const deck = buildSlideDeck([2, 0, 1]);
    expect(deck).toEqual([
      { kind: "title", songIndex: 0 },
      { kind: "verse", songIndex: 0, verseIndex: 0 },
      { kind: "verse", songIndex: 0, verseIndex: 1 },
      { kind: "title", songIndex: 1 },
      { kind: "title", songIndex: 2 },
      { kind: "verse", songIndex: 2, verseIndex: 0 },
    ]);
  });
});

describe("stepSlide / verseSlideIndex", () => {
  const deck = buildSlideDeck([2, 3]);

  it("moves within the deck and stops at both ends", () => {
    expect(stepSlide(0, "next", deck)).toBe(1);
    expect(stepSlide(0, "prev", deck)).toBe(0);
    expect(stepSlide(deck.length - 1, "next", deck)).toBe(deck.length - 1);
    expect(stepSlide(4, "first", deck)).toBe(0);
    expect(stepSlide(1, "last", deck)).toBe(deck.length - 1);
  });

  it("jumps to the next or previous song's title", () => {
    expect(stepSlide(1, "nextSong", deck)).toBe(3);
    expect(stepSlide(5, "prevSong", deck)).toBe(3);
    expect(stepSlide(3, "prevSong", deck)).toBe(0);
    expect(stepSlide(4, "nextSong", deck)).toBe(4);
  });

  it("finds verse n of the song on screen", () => {
    expect(verseSlideIndex(0, 2, deck)).toBe(2);
    expect(verseSlideIndex(4, 1, deck)).toBe(4);
    expect(verseSlideIndex(4, 3, deck)).toBe(6);
    expect(verseSlideIndex(4, 9, deck)).toBeNull();
  });

  it("prefers the verse headed n番 when the song has unnumbered parts", () => {
    const labels = [["1番", "2番"], ["", "1番", "2番"]];
    expect(verseSlideIndex(4, 1, deck, labels)).toBe(5);
    expect(verseSlideIndex(4, 2, deck, labels)).toBe(6);
    expect(verseSlideIndex(4, 3, deck, labels)).toBe(6);
  });
});

describe("slideKeyAction", () => {
  it("maps presentation keys", () => {
    expect(slideKeyAction("ArrowRight")).toEqual({ type: "move", move: "next" });
    expect(slideKeyAction(" ")).toEqual({ type: "move", move: "next" });
    expect(slideKeyAction("PageDown")).toEqual({ type: "move", move: "next" });
    expect(slideKeyAction("ArrowLeft")).toEqual({ type: "move", move: "prev" });
    expect(slideKeyAction("PageUp")).toEqual({ type: "move", move: "prev" });
    expect(slideKeyAction("Home")).toEqual({ type: "move", move: "first" });
    expect(slideKeyAction("End")).toEqual({ type: "move", move: "last" });
    expect(slideKeyAction("n")).toEqual({ type: "move", move: "nextSong" });
    expect(slideKeyAction("p")).toEqual({ type: "move", move: "prevSong" });
    expect(slideKeyAction("3")).toEqual({ type: "verse", verse: 3 });
    expect(slideKeyAction("0")).toEqual({ type: "verse", verse: 10 });
    expect(slideKeyAction("f")).toEqual({ type: "fullscreen" });
    expect(slideKeyAction("v")).toEqual({ type: "toggleVertical" });
    expect(slideKeyAction("r")).toEqual({ type: "toggleRuby" });
    expect(slideKeyAction("Escape")).toEqual({ type: "exit" });
    expect(slideKeyAction("x")).toBeNull();
  });
});

describe("estimateSlideFontSize", () => {
  it("is limited by the longest line in horizontal writing", () => {
    const size = estimateSlideFontSize({ lineLengths: [20, 10], width: 1000, height: 1000, vertical: false });
    expect(size).toBeLessThanOrEqual(1000 / 20);
    expect(size).toBeGreaterThan(30);
  });

  it("is limited by the number of lines when there are many", () => {
    const size = estimateSlideFontSize({ lineLengths: Array(15).fill(5), width: 1600, height: 900, vertical: false });
    expect(size * 15).toBeLessThanOrEqual(900);
  });

  it("swaps the directions in vertical writing", () => {
    const horizontal = estimateSlideFontSize({ lineLengths: [20], width: 1600, height: 900, vertical: false });
    const vertical = estimateSlideFontSize({ lineLengths: [20], width: 1600, height: 900, vertical: true });
    expect(vertical).toBeLessThan(horizontal);
  });

  it("gets larger with a tighter line pitch (furigana hidden)", () => {
    const base = { lineLengths: Array(8).fill(10), width: 1600, height: 900, vertical: false };
    expect(estimateSlideFontSize({ ...base, linePitch: 1.45 })).toBeGreaterThan(estimateSlideFontSize(base));
  });

  it("never goes below the minimum or above the maximum", () => {
    expect(estimateSlideFontSize({ lineLengths: [200], width: 100, height: 100, vertical: false })).toBe(12);
    expect(estimateSlideFontSize({ lineLengths: [1], width: 10000, height: 10000, vertical: false })).toBe(240);
    expect(estimateSlideFontSize({ lineLengths: [], width: 1000, height: 1000, vertical: false })).toBeGreaterThan(0);
  });
});

describe("slide markup from a tampered lyrics page", () => {
  it.each([
    ["a tag rebuilt from what is left after removing another", `<<b>img src=x onerror=alert(1)>`],
    ["a script hidden inside a script", `<scr<script></script>ipt>alert(1)</script>`],
    ["an svg with a load handler", `<svg onload=alert(1)>`],
    ["a ruby tag carrying a handler", `<ruby onclick="alert(1)"><rb>都</rb></ruby>`],
  ])("never lets %s through as markup", (_label, input) => {
    const line = sanitizeSlideLine(input);
    expect(line.replace(/<\/?(?:ruby|rb|rt|rp)>/g, "")).not.toMatch(/[<>"]/);
    const label = formatVerseLabel(`${input} ( よみ )`);
    expect(label.replace(/<\/?(?:ruby|rb|rt|rp)>/g, "")).not.toMatch(/[<>"]/);
  });

  it("keeps a lone < as text", () => {
    expect(sanitizeSlideLine("a < b")).toBe("a &lt; b");
  });
});

import { buildLyricPhrases, findLyricPosition, joinSyllables, lineWidthInChars, spaceSyllables } from "../../src/domain/lyricPhrases";

/** Notes one after another: [text, length in seconds], with an optional rest before. */
function line(items: Array<[string | undefined, number, number?]>) {
  let at = 0;
  return items.map(([lyric, length, restBefore = 0]) => {
    at += restBefore;
    const item = { lyric, startSec: at, endSec: at + length };
    at += length;
    return item;
  });
}

const texts = (phrases: ReturnType<typeof buildLyricPhrases>) =>
  phrases.map((phrase) => phrase.syllables.map((syllable) => syllable.text).join(""));

describe("buildLyricPhrases", () => {
  it("ends a phrase at 、 and 。", () => {
    const phrases = buildLyricPhrases(
      line([
        ["は", 0.4], ["な", 0.4], ["の", 0.4], ["か", 0.4], ["た", 0.4], ["だ", 0.4], ["よ", 0.4], ["う、", 0.8],
        ["う", 0.4], ["た", 0.4], ["げ", 0.4], ["の", 0.4], ["む", 0.4], ["し", 0.4], ["ろ。", 0.8],
      ]),
    );

    expect(texts(phrases)).toEqual(["はなのかただよう、", "うたげのむしろ。"]);
    expect(phrases[0].startSec).toBeCloseTo(0);
    expect(phrases[0].endSec).toBeCloseTo(3.6);
    expect(phrases[1].startSec).toBeCloseTo(3.6);
  });

  it("keeps a phrase of up to 16 characters on one line (punctuation not counted)", () => {
    // the songs are full of long-short pairs; cutting at the longest note would split words
    const phrases = buildLyricPhrases(
      line([
        ["み", 0.45], ["や", 0.15], ["こ", 0.45], ["ぞ", 0.15], ["や", 0.45], ["よ", 0.15], ["い", 0.45], ["の", 0.15],
        ["く", 0.45], ["も", 0.15], ["む", 0.45], ["ら", 0.15], ["さ", 0.45], ["き", 0.15], ["に、", 0.9],
        ["は", 0.45], ["な", 0.15], ["の。", 0.9],
      ]),
    );

    expect(texts(phrases)).toEqual(["みやこぞやよいのくもむらさきに、", "はなの。"]);
  });

  it("cuts a song written without punctuation after its held notes, a line at a time", () => {
    const verse = (words: string) =>
      Array.from(words).map((char, index, all): [string, number] => [
        char,
        index === all.length - 1 ? 0.8 : index === 6 ? 0.4 : index % 2 === 0 ? 0.3 : 0.1,
      ]);
    const phrases = buildLyricPhrases(
      line([...verse("サタンしすときなにをみる"), ...verse("とけざるのろいおにがしま"), ...verse("われたびだちのときをまつ")]),
    );

    expect(texts(phrases)).toEqual(["サタンしすときなにをみる", "とけざるのろいおにがしま", "われたびだちのときをまつ"]);
  });

  it("when two held notes follow each other, the line ends after the second", () => {
    const steady = (words: string) => Array.from(words).map((char): [string, number] => [char, 0.3]);
    const phrases = buildLyricPhrases(
      line([...steady("あいうえおか"), ["き", 0.8], ["く", 0.8], ...steady("けこさしすせそたち"), ["つ。", 0.8]]),
    );

    expect(texts(phrases)).toEqual(["あいうえおかきく", "けこさしすせそたちつ。"]);
  });

  it("prefers a rest to a held note as the place to cut", () => {
    const steady = (words: string) => Array.from(words).map((char): [string, number] => [char, 0.3]);
    const phrases = buildLyricPhrases(
      line([...steady("あいうえおか"), ["き", 0.7], ...steady("く"), ["け", 0.3, 0.9], ...steady("こさしすせそたち"), ["つ。", 0.8]]),
    );

    expect(texts(phrases)).toEqual(["あいうえおかきく", "けこさしすせそたちつ。"]);
  });

  it("lets a very short phrase share the line with the next one", () => {
    const steady = (words: string) => Array.from(words).map((char): [string, number] => [char, 0.3]);
    const phrases = buildLyricPhrases(
      line([["あ", 0.3], ["あ、", 0.6], ...steady("みつとせのこうえい"), ["よ、", 0.8], ...steady("はろかな"), ["り。", 0.8]]),
    );

    expect(texts(phrases)).toEqual(["ああ、みつとせのこうえいよ、", "はろかなり。"]);
  });

  // notes of the same length: nothing in the music says where to cut
  const steady = (words: string) => Array.from(words).map((char): [string, number] => [char, 0.3]);

  it("cuts even notes into two lines of the same length", () => {
    expect(texts(buildLyricPhrases(line(steady("あいうえおかきくけこさしすせそたちつてとなぬ"))))).toEqual([
      "あいうえおかきくけこさ",
      "しすせそたちつてとなぬ",
    ]);
  });

  it("does not start a line with a sound that cannot start a word", () => {
    // the same 22 notes, but the second half would start with ん
    expect(texts(buildLyricPhrases(line(steady("あいうえおかきくけこさんすせそたちつてとなぬ"))))).toEqual([
      "あいうえおかきくけこさん",
      "すせそたちつてとなぬ",
    ]);
    expect(texts(buildLyricPhrases(line(steady("あいうえおかきくけこさーすせそたちつてとなぬ"))))[1]).toBe("すせそたちつてとなぬ");
  });

  it("rather ends a line with a particle than starts the next one with it", () => {
    expect(texts(buildLyricPhrases(line(steady("あいうえおかきくけこさのすせそたちつてとなぬ"))))).toEqual([
      "あいうえおかきくけこさの",
      "すせそたちつてとなぬ",
    ]);
    expect(texts(buildLyricPhrases(line(steady("てんよりおつるカムイのばくふちにとどろくや"))))).toEqual([
      "てんよりおつるカムイの",
      "ばくふちにとどろくや",
    ]);
  });

  it("only uses the notes that carry words, in the order they are sung", () => {
    const notes = line([["あ", 0.5], [undefined, 0.5], ["き。", 0.5]]);

    expect(texts(buildLyricPhrases([notes[2], notes[1], notes[0]]))).toEqual(["あき。"]);
    expect(buildLyricPhrases(line([[undefined, 1]]))).toEqual([]);
  });

  it("never makes a phrase longer than the line, even with nothing to go by", () => {
    const even = line(Array.from({ length: 40 }, () => ["ら", 0.3] as [string, number]));

    for (const phrase of buildLyricPhrases(even)) {
      expect(phrase.syllables.length).toBeLessThanOrEqual(16);
      expect(phrase.syllables.length).toBeGreaterThanOrEqual(8);
      expect(phrase.syllables.length).toBeGreaterThan(0);
    }
  });
});

describe("findLyricPosition", () => {
  // 「はなのかおり、」 from 0 to 4.0, then a rest, 「ただよいて。」 from 6.0
  const phrases = buildLyricPhrases(
    line([
      ["は", 0.5], ["な", 0.5], ["の", 0.5], ["か", 0.5], ["お", 0.5], ["り、", 1.5],
      ["た", 0.5, 2.0], ["だ", 0.5], ["よ", 0.5], ["い", 0.5], ["て。", 1.0],
    ]),
  );

  it("shows the first phrase before anything is sung", () => {
    expect(findLyricPosition(phrases, 0)).toEqual({ phraseIndex: 0, sungCount: 1, activeIndex: 0 });
    expect(findLyricPosition(phrases, -1)).toEqual({ phraseIndex: 0, sungCount: 0, activeIndex: null });
  });

  it("counts the syllables already started and names the one being sung", () => {
    expect(findLyricPosition(phrases, 0.7)).toEqual({ phraseIndex: 0, sungCount: 2, activeIndex: 1 });
    expect(findLyricPosition(phrases, 3.9)).toEqual({ phraseIndex: 0, sungCount: 6, activeIndex: 5 });
  });

  it("shows no line through a long stretch without words", () => {
    // an introduction of 30 s, two lines, 20 s of playing, a last line, and 20 s more
    const far = buildLyricPhrases(
      line([
        ["は", 0.5, 30], ["な", 0.5], ["の", 0.5], ["か", 0.5], ["お", 0.5], ["り、", 1.5],
        ["た", 0.5, 20], ["だ", 0.5], ["よ", 0.5], ["い", 0.5], ["て。", 1.0],
      ]),
    );

    expect(findLyricPosition(far, 5)).toBeNull();
    // the first line comes a few seconds before it is sung
    expect(findLyricPosition(far, 23)).toEqual({ phraseIndex: 0, sungCount: 0, activeIndex: null });
    // sung by 34 s: it stays a while, goes, and the next one comes before its first note at 54 s
    expect(findLyricPosition(far, 37)).toEqual({ phraseIndex: 0, sungCount: 6, activeIndex: null });
    expect(findLyricPosition(far, 44)).toBeNull();
    expect(findLyricPosition(far, 50)).toEqual({ phraseIndex: 1, sungCount: 0, activeIndex: null });
    // the last line, sung by 57 s
    expect(findLyricPosition(far, 60)?.phraseIndex).toBe(1);
    expect(findLyricPosition(far, 70)).toBeNull();
  });

  it("moves on to the next phrase shortly after one ends, before its first note", () => {
    // the first phrase ends at 4.0, the next starts at 6.0
    expect(findLyricPosition(phrases, 4.2)).toEqual({ phraseIndex: 0, sungCount: 6, activeIndex: null });
    expect(findLyricPosition(phrases, 4.5)).toEqual({ phraseIndex: 0, sungCount: 6, activeIndex: null });
    expect(findLyricPosition(phrases, 4.7)).toEqual({ phraseIndex: 1, sungCount: 0, activeIndex: null });
    expect(findLyricPosition(phrases, 5.2)).toEqual({ phraseIndex: 1, sungCount: 0, activeIndex: null });
    expect(findLyricPosition(phrases, 6.1)).toEqual({ phraseIndex: 1, sungCount: 1, activeIndex: 0 });
  });

  it("stays on the last phrase for a while after it is sung, then shows no line", () => {
    // the last phrase ends at 9.0
    expect(findLyricPosition(phrases, 12)).toEqual({ phraseIndex: 1, sungCount: 5, activeIndex: null });
    expect(findLyricPosition(phrases, 99)).toBeNull();
  });

  it("has nothing to show for a song without words", () => {
    expect(findLyricPosition([], 3)).toBeNull();
  });
});

describe("joinSyllables", () => {
  it("writes kana without gaps and sets the syllables of Latin words apart", () => {
    expect(joinSyllables([{ text: "み" }, { text: "や" }, { text: "こ、" }])).toBe("みやこ、");
    expect(joinSyllables([{ text: "Erst" }, { text: "kommt" }, { text: "der," }, { text: "tra" }])).toBe(
      "Erst kommt der, tra",
    );
  });
});

describe("spaceSyllables", () => {
  it("puts the space in front of the syllable that needs one", () => {
    expect(spaceSyllables([{ text: "み" }, { text: "や" }])).toEqual(["み", "や"]);
    expect(spaceSyllables([{ text: "Erst" }, { text: "kommt" }])).toEqual(["Erst", " kommt"]);
  });
});

describe("lineWidthInChars", () => {
  it("counts kana as one and Latin letters as about half", () => {
    expect(lineWidthInChars("みやこぞ")).toBe(4);
    expect(lineWidthInChars("Erst")).toBeCloseTo(2.2, 5);
  });
});

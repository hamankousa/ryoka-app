/**
 * Text matching for the search field. People type what they hear, often without converting it to
 * kanji (or while the keyboard is still converting), so a title is matched in every mix of its
 * written form and its readings.
 */

// Old or variant letters of the song book -> the letters keyboards give.
const LETTER_VARIANTS: Record<string, string> = {
  惡: "悪", 遙: "遥", 濱: "浜", 澤: "沢", 壽: "寿", 龍: "竜", 惠: "恵", 嶋: "島", 萠: "萌", 嵜: "崎", 﨑: "崎", 髙: "高",
  // letters that sound the same
  ゐ: "い", ゑ: "え", を: "お", づ: "ず", ぢ: "じ",
};

const IGNORED = /[\s・、。，．,.!?！？'"“”‘’()（）[\]「」『』〜～~\-‐-―−:：;；/／|]/g;

/** One form for text that should count as the same: width, case, katakana, old letters, marks. */
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/./gu, (letter) => LETTER_VARIANTS[letter] ?? letter)
    .replace(IGNORED, "");
}

const SMALL_KANA: Record<string, string> = {
  ぁ: "あ", ぃ: "い", ぅ: "う", ぇ: "え", ぉ: "お", っ: "つ", ゃ: "や", ゅ: "ゆ", ょ: "よ", ゎ: "わ",
};

/** Without voicing marks and small kana: what a phone keyboard shows before those are added. */
export function foldKanaMarks(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[゙゚]/g, "")
    .normalize("NFC")
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (letter) => SMALL_KANA[letter]);
}

/** The words of a query. Letters still waiting to become kana ("みやk") are left out. */
export function parseSearchQuery(query: string): string[] {
  return query
    .replace(/[ａ-ｚＡ-Ｚ]+$/, "")
    .replace(/([ぁ-ヿ㐀-鿿])[a-z]{1,3}$/i, "$1")
    .split(/\s+/)
    .map(normalizeSearchText)
    .filter((word) => word.length > 0);
}

const RUBY = /([㐀-鿿豈-﫿々]+|[A-Za-z]+)\[([^\][]+)\]/g;
/** No title comes near this; it only keeps a broken list from filling the memory. */
const MAX_VARIANTS = 512;

/** "都[みやこ]ぞ弥生[やよい]" -> 都ぞ弥生, みやこぞ弥生, 都ぞやよい, みやこぞやよい. */
export function expandRuby(titleRuby: string): string[] {
  let variants = [""];
  const append = (choices: string[]) => {
    const next = variants.flatMap((head) => choices.map((choice) => head + choice));
    variants = next.length <= MAX_VARIANTS ? next : variants.map((head) => head + choices[0]);
  };
  let end = 0;
  for (const match of titleRuby.matchAll(RUBY)) {
    append([titleRuby.slice(end, match.index)]);
    append([match[1], ...match[2].split("|")]);
    end = match.index + match[0].length;
  }
  append([titleRuby.slice(end)]);
  return variants;
}

const KANJI_DIGITS = "〇一二三四五六七八九";

/** 昭和四十九年 -> 昭和49年 (up to 999). */
export function kanjiNumbersToArabic(text: string): string {
  return text.replace(/[一二三四五六七八九十百]+/g, (word) => {
    let total = 0;
    let digit = 0;
    for (const char of word) {
      if (char === "百" || char === "十") {
        total += (digit || 1) * (char === "百" ? 100 : 10);
        digit = 0;
      } else {
        digit = KANJI_DIGITS.indexOf(char);
      }
    }
    return String(total + digit);
  });
}

/**
 * Lyrics slides for a big screen (projector / TV at a 寮歌祭).
 * Pure logic: split the lyrics HTML into verses, order the slides, map keys, guess a font size.
 */

import { HtmlAllowList, sanitizeHtmlWithAllowList } from "./htmlAllowList";

export type SlideVerse = {
  /** "1番", a heading such as "詩", or "" when the song has no verse headings. */
  label: string;
  /** One entry per line; inline HTML with ruby markup only. */
  lines: string[];
};

export type Slide = { kind: "title"; songIndex: number } | { kind: "verse"; songIndex: number; verseIndex: number };

export type SlideMove = "next" | "prev" | "first" | "last" | "nextSong" | "prevSong";

export type SlideKeyAction =
  | { type: "move"; move: SlideMove }
  | { type: "verse"; verse: number }
  | { type: "fullscreen" }
  | { type: "toggleVertical" }
  | { type: "toggleRuby" }
  | { type: "exit" };

const RUBY_ONLY: HtmlAllowList = { tags: new Set(["ruby", "rb", "rt", "rp"]), attributes: new Set() };
const TEXT_ONLY: HtmlAllowList = { tags: new Set(), attributes: new Set() };

/** Keep only <ruby>/<rb>/<rt>/<rp> (without attributes); everything else becomes plain text. */
export function sanitizeSlideLine(html: string): string {
  return sanitizeHtmlWithAllowList(html, RUBY_ONLY).replace(/\s+/g, " ").trim();
}

/** Number of characters on screen (readings and markup not counted). */
export function slideTextLength(html: string): number {
  const text = html
    .replace(/<rt>[\s\S]*?<\/rt>/gi, "")
    .replace(/<rp>[\s\S]*?<\/rp>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-zA-Z0-9#]+;/g, "_");
  return Array.from(text).length;
}

/** "1." → "1番". Headings written as "春 ( はる ) の…" become ruby. */
export function formatVerseLabel(raw: string): string {
  // plain, escaped text: the ruby built below from it is the only markup the label can hold
  const text = sanitizeHtmlWithAllowList(raw, TEXT_ONLY).replace(/\s+/g, " ").trim();
  const number = /^(\d+)\.?$/.exec(text);
  if (number) {
    return `${Number(number[1])}番`;
  }
  const withoutDot = text.replace(/\.$/, "");
  if (!/\(\s*[^()]+\s*\)/.test(withoutDot)) {
    return withoutDot;
  }
  return withoutDot
    .replace(/(\S+)\s*\(\s*([^()]+?)\s*\)/g, "<ruby><rb>$1</rb><rp>(</rp><rt>$2</rt><rp>)</rp></ruby>")
    .replace(/\s+/g, "");
}

function readLines(html: string): string[] {
  const lines: string[] = [];
  const pattern = /<p[^>]*class="[^"]*lyric-line[^"]*"[^>]*>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const line = sanitizeSlideLine(match[1]);
    if (line.length > 0) {
      lines.push(line);
    }
  }
  return lines;
}

/** Split a lyrics page (ryoka-content lyrics/*.html, format v2) into verses. */
export function parseLyricsVerses(html: string | null | undefined): SlideVerse[] {
  const source = html ?? "";
  const verses: SlideVerse[] = [];
  const sectionPattern = /<section[^>]*class="[^"]*\bverse\b[^"]*"[^>]*>([\s\S]*?)<\/section>/gi;
  let match: RegExpExecArray | null;
  let sawSection = false;
  while ((match = sectionPattern.exec(source))) {
    sawSection = true;
    const body = match[1];
    const labelMatch = /<h2[^>]*class="[^"]*verse-label[^"]*"[^>]*>([\s\S]*?)<\/h2>/i.exec(body);
    const lines = readLines(body);
    if (lines.length > 0) {
      verses.push({ label: formatVerseLabel(labelMatch?.[1] ?? ""), lines });
    }
  }
  if (!sawSection) {
    const lines = readLines(source);
    if (lines.length > 0) {
      verses.push({ label: "", lines });
    }
  }
  return verses;
}

/** A title slide for each song, followed by one slide per verse. */
export function buildSlideDeck(verseCounts: number[]): Slide[] {
  const deck: Slide[] = [];
  verseCounts.forEach((count, songIndex) => {
    deck.push({ kind: "title", songIndex });
    for (let verseIndex = 0; verseIndex < count; verseIndex += 1) {
      deck.push({ kind: "verse", songIndex, verseIndex });
    }
  });
  return deck;
}

function titleIndexOf(songIndex: number, deck: Slide[]) {
  return deck.findIndex((slide) => slide.kind === "title" && slide.songIndex === songIndex);
}

export function stepSlide(current: number, move: SlideMove, deck: Slide[]): number {
  const last = Math.max(0, deck.length - 1);
  const index = Math.min(last, Math.max(0, current));
  const songIndex = deck[index]?.songIndex ?? 0;
  switch (move) {
    case "next":
      return Math.min(last, index + 1);
    case "prev":
      return Math.max(0, index - 1);
    case "first":
      return 0;
    case "last":
      return last;
    case "nextSong": {
      const next = titleIndexOf(songIndex + 1, deck);
      return next >= 0 ? next : index;
    }
    case "prevSong": {
      const own = titleIndexOf(songIndex, deck);
      if (own >= 0 && own < index) {
        return own;
      }
      const previous = titleIndexOf(songIndex - 1, deck);
      return previous >= 0 ? previous : index;
    }
  }
}

/**
 * Slide index of verse `verse` (1-based) of the song on screen, or null if it has no such verse.
 * With `labels` (per song, per verse), a verse headed "n番" wins over the n-th verse,
 * because some songs have unnumbered parts (refrains) between the numbered verses.
 */
export function verseSlideIndex(current: number, verse: number, deck: Slide[], labels?: string[][]): number | null {
  const songIndex = deck[current]?.songIndex;
  if (songIndex === undefined) {
    return null;
  }
  const songLabels = labels?.[songIndex] ?? [];
  const labelled = songLabels.indexOf(`${verse}番`);
  const verseIndex = labelled >= 0 ? labelled : verse - 1;
  const found = deck.findIndex(
    (slide) => slide.kind === "verse" && slide.songIndex === songIndex && slide.verseIndex === verseIndex,
  );
  return found >= 0 ? found : null;
}

export function slideKeyAction(key: string): SlideKeyAction | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
    case " ":
    case "Enter":
    case "PageDown":
      return { type: "move", move: "next" };
    case "ArrowLeft":
    case "ArrowUp":
    case "Backspace":
    case "PageUp":
      return { type: "move", move: "prev" };
    case "Home":
      return { type: "move", move: "first" };
    case "End":
      return { type: "move", move: "last" };
    case "Escape":
      return { type: "exit" };
  }
  if (/^[0-9]$/.test(key)) {
    return { type: "verse", verse: key === "0" ? 10 : Number(key) };
  }
  switch (key.toLowerCase()) {
    case "n":
      return { type: "move", move: "nextSong" };
    case "p":
      return { type: "move", move: "prevSong" };
    case "f":
      return { type: "fullscreen" };
    case "v":
      return { type: "toggleVertical" };
    case "r":
      return { type: "toggleRuby" };
  }
  return null;
}

const MIN_FONT = 12;
const MAX_FONT = 240;
/** Line pitch in font sizes: room for the furigana above each line, tighter without it. */
export const SLIDE_LINE_PITCH = 1.8;
export const SLIDE_LINE_PITCH_NO_RUBY = 1.45;

/**
 * First guess for the font size that fits a verse in the box.
 * The screen measures the result afterwards and shrinks it if it still overflows.
 */
export function estimateSlideFontSize(options: {
  lineLengths: number[];
  width: number;
  height: number;
  vertical: boolean;
  /** Line pitch in font sizes (default: with furigana). */
  linePitch?: number;
}): number {
  const longest = Math.max(1, ...options.lineLengths);
  const lineCount = Math.max(1, options.lineLengths.length);
  // Along a line (characters) and across lines (line pitch).
  const along = options.vertical ? options.height : options.width;
  const across = options.vertical ? options.width : options.height;
  const size = Math.min(along / (longest * 1.04), across / (lineCount * (options.linePitch ?? SLIDE_LINE_PITCH)));
  return Math.round(Math.min(MAX_FONT, Math.max(MIN_FONT, size)));
}

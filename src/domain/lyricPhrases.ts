/**
 * The words of a song cut into phrases of one line each, from the notes that carry a syllable
 * (see midiLyrics.ts), and where the singing is among them at a given time.
 */

export type LyricSyllable = {
  text: string;
  startSec: number;
  endSec: number;
};

export type LyricPhrase = {
  syllables: LyricSyllable[];
  startSec: number;
  endSec: number;
};

export type LyricPosition = {
  /** The phrase to show. */
  phraseIndex: number;
  /** How many of its syllables have started. */
  sungCount: number;
  /** The syllable being sung now, if any. */
  activeIndex: number | null;
};

type NoteWithWords = { lyric?: string; startSec: number; endSec: number };

/** Characters (not counting punctuation) one line of the player holds, at its smallest size. */
export const MAX_PHRASE_CHARS = 16;
/** The length a line is aimed at (a 7-5 line of a song is 12). */
const TARGET_PHRASE_CHARS = 12;
/** Lines shorter than this are avoided. */
const SHORT_PHRASE_CHARS = 6;
/** What one more line costs: a cutting point has to be at least this good to be used. */
const LINE_COST = 0.75;
/** What each character short of SHORT_PHRASE_CHARS costs. */
const SHORT_CHAR_COST = 0.4;
/** What a length away from the aimed one costs (per character, squared): only a nudge. */
const LENGTH_COST = 0.01;
/** Words do not start with these: a line never begins with one. */
const NEVER_FIRST = "んンーっッゃゅょャュョぁぃぅぇぉァィゥェォを";
/** Particles: a line rather ends with one than begins with one. */
const PARTICLES = "のにをはがてでともへ";
/** How long a finished phrase stays before the next one is shown ahead of its first note. */
const LINGER_SEC = 0.6;
/**
 * How long before its first note a line is shown, and how long a sung line stays when nothing
 * follows. Through a longer stretch without words (an introduction, an interlude) no line is shown.
 */
const LEAD_SEC = 8;

const PUNCTUATION = "、。，．,.!?！？;；:：";
const PHRASE_END = new RegExp(`[${PUNCTUATION}]$`);
const PUNCTUATION_ALL = new RegExp(`[${PUNCTUATION}]`, "g");

function charsOf(syllable: LyricSyllable) {
  return Array.from(syllable.text.replace(PUNCTUATION_ALL, "")).length;
}

function charCount(syllables: LyricSyllable[]) {
  let count = 0;
  for (const syllable of syllables) {
    count += charsOf(syllable);
  }
  return count;
}

function median(values: number[]) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

function lastChar(text: string) {
  const chars = Array.from(text.replace(PUNCTUATION_ALL, ""));
  return chars[chars.length - 1] ?? "";
}

/**
 * How good it is to end a line after each syllable. A line of a song ends on a held note or
 * before a rest. The songs are full of long-short pairs (ターンタ), so "longer than usual" says
 * little: a note is measured against the long notes of its own song (the longest tenth). When
 * the next note is held just as long, the line ends after that one. Where the music says
 * nothing, the words help a little: a line ends with a particle rather than starts with one.
 */
function cutStrengths(syllables: LyricSyllable[]) {
  const steps = syllables.map((syllable, index) =>
    index + 1 < syllables.length
      ? syllables[index + 1].startSec - syllable.startSec
      : syllable.endSec - syllable.startSec,
  );
  const sorted = [...steps].sort((a, b) => a - b);
  const usual = sorted[sorted.length >> 1] || 1;
  // in a song of even notes nothing stands out: then no note counts as held
  const held = Math.max(sorted[Math.floor((sorted.length - 1) * 0.9)] || 1, usual * 1.5);
  return syllables.map((syllable, index) => {
    const next = syllables[index + 1];
    if (!next) {
      return 0;
    }
    const rest = Math.max(0, next.startSec - syllable.endSec);
    let strength = Math.min(2, steps[index] / held) + Math.min(1, rest / held);
    if (steps[index + 1] >= steps[index] * 0.9) {
      strength *= 0.5;
    }
    if (PARTICLES.includes(lastChar(syllable.text))) {
      strength += 0.3;
    }
    const first = Array.from(next.text)[0] ?? "";
    if (NEVER_FIRST.includes(first)) {
      strength -= 3;
    } else if (PARTICLES.includes(first)) {
      strength -= 0.4;
    }
    return strength;
  });
}

/**
 * Cuts a stretch of words too long for one line into lines, at its held notes and rests: every
 * cutting point good enough is used, unless it would leave a very short line, and no line is
 * longer than the player can show.
 */
function fitToLines(syllables: LyricSyllable[], strengths: number[]): LyricSyllable[][] {
  if (charCount(syllables) <= MAX_PHRASE_CHARS || syllables.length < 2) {
    return [syllables];
  }
  const count = syllables.length;
  const upTo = [0];
  for (const syllable of syllables) {
    upTo.push(upTo[upTo.length - 1] + charsOf(syllable));
  }
  // best[end]: the lowest cost of the lines that hold the first `end` syllables
  const best = new Array<number>(count + 1).fill(Number.POSITIVE_INFINITY);
  const lineStart = new Array<number>(count + 1).fill(-1);
  best[0] = 0;
  for (let end = 1; end <= count; end += 1) {
    for (let start = end - 1; start >= 0; start -= 1) {
      const length = upTo[end] - upTo[start];
      if (length > MAX_PHRASE_CHARS && end - start > 1) {
        break;
      }
      const cost =
        best[start] +
        LINE_COST +
        Math.max(0, SHORT_PHRASE_CHARS - length) * SHORT_CHAR_COST +
        LENGTH_COST * (length - TARGET_PHRASE_CHARS) ** 2 -
        (start > 0 ? strengths[start - 1] : 0);
      if (cost < best[end]) {
        best[end] = cost;
        lineStart[end] = start;
      }
    }
  }
  const pieces: LyricSyllable[][] = [];
  for (let end = count; end > 0; end = lineStart[end]) {
    pieces.unshift(syllables.slice(lineStart[end], end));
  }
  return pieces;
}

export function buildLyricPhrases(notes: NoteWithWords[]): LyricPhrase[] {
  const syllables: LyricSyllable[] = notes
    .filter((note) => note.lyric && Number.isFinite(note.startSec) && Number.isFinite(note.endSec))
    .map((note) => ({ text: note.lyric as string, startSec: note.startSec, endSec: note.endSec }))
    .sort((a, b) => a.startSec - b.startSec);
  if (syllables.length === 0) {
    return [];
  }
  const strengths = cutStrengths(syllables);

  // 1. Where the words themselves say a phrase ends (、 and 。). A song written without
  //    punctuation is one long stretch, cut in step 3.
  const stretches: Array<{ from: number; to: number }> = [];
  let from = 0;
  syllables.forEach((syllable, index) => {
    if (PHRASE_END.test(syllable.text) || index === syllables.length - 1) {
      stretches.push({ from, to: index + 1 });
      from = index + 1;
    }
  });

  // 2. A very short phrase ("ああ、") shares the line with the next one when both fit.
  const joined: Array<{ from: number; to: number }> = [];
  for (const stretch of stretches) {
    const before = joined[joined.length - 1];
    if (
      before &&
      charCount(syllables.slice(before.from, before.to)) <= 4 &&
      charCount(syllables.slice(before.from, stretch.to)) <= TARGET_PHRASE_CHARS
    ) {
      before.to = stretch.to;
    } else {
      joined.push({ ...stretch });
    }
  }

  // 3. What is still too long for a line is cut at its held notes and rests.
  return joined
    .flatMap((stretch) =>
      fitToLines(syllables.slice(stretch.from, stretch.to), strengths.slice(stretch.from, stretch.to)),
    )
    .map((piece) => ({
      syllables: piece,
      startSec: piece[0].startSec,
      endSec: piece[piece.length - 1].endSec,
    }));
}

/** The first phrase that starts after `sec`, as a position in `phrases`. */
function firstStartingAfter(phrases: LyricPhrase[], sec: number) {
  let low = 0;
  let high = phrases.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (phrases[middle].startSec <= sec) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export function findLyricPosition(phrases: LyricPhrase[], positionSec: number): LyricPosition | null {
  if (phrases.length === 0) {
    return null;
  }
  const position = Number.isFinite(positionSec) ? positionSec : 0;
  let phraseIndex = Math.max(0, firstStartingAfter(phrases, position) - 1);
  if (position >= phrases[phraseIndex].endSec + LINGER_SEC) {
    const next = phrases[phraseIndex + 1];
    if (next && next.startSec - position <= LEAD_SEC) {
      // between two phrases: show the one that comes next, so it can be read before it is sung
      phraseIndex += 1;
    } else if (position >= phrases[phraseIndex].endSec + LEAD_SEC) {
      // a long stretch without words: a line that is not being sung would only mislead
      return null;
    }
  } else if (phrases[phraseIndex].startSec - position > LEAD_SEC) {
    return null;
  }
  const { syllables } = phrases[phraseIndex];
  let sungCount = 0;
  while (sungCount < syllables.length && syllables[sungCount].startSec <= position) {
    sungCount += 1;
  }
  // a syllable stays "the one being sung" through a short rest, until the next one starts
  const last = sungCount - 1;
  const stillSung =
    last >= 0 && (last + 1 < syllables.length ? true : position < syllables[last].endSec);
  return { phraseIndex, sungCount, activeIndex: stillSung ? last : null };
}

/**
 * The syllables of a phrase as they are written side by side. Kana follow each other without a
 * gap; words in Latin letters (a few songs are in German or English) would run together, so
 * their syllables are set apart by a space in front.
 */
export function spaceSyllables(syllables: Array<{ text: string }>): string[] {
  const spaced: string[] = [];
  let before = "";
  for (const { text } of syllables) {
    const apart = /[A-Za-z\u00c0-\u024f.,!?;:']$/.test(before) && /^[A-Za-z\u00c0-\u024f]/.test(text);
    spaced.push(apart ? ` ${text}` : text);
    before = text;
  }
  return spaced;
}

/** The syllables of a phrase as one line of text. */
export function joinSyllables(syllables: Array<{ text: string }>): string {
  return spaceSyllables(syllables).join("");
}

/**
 * How wide a line is, in characters of full width: kana and kanji count one, Latin letters and
 * spaces about half.
 */
export function lineWidthInChars(line: string): number {
  let width = 0;
  for (const char of line) {
    width += char.charCodeAt(0) < 0x2e80 ? 0.55 : 1;
  }
  return width;
}

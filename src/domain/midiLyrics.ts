/**
 * The words written in a song's MIDI file: one "lyrics" event per syllable, at the tick of the
 * note it is sung on (the score program writes them next to the tune).
 */

/**
 * The MIDI parser hands over every byte of a text event as one character. The files are UTF-8,
 * so the bytes are put back together here. Bytes that are not UTF-8 are dropped rather than
 * shown as broken characters. (Written out by hand: not every engine the app runs on has
 * TextDecoder.)
 */
export function decodeMidiText(raw: string): string {
  let text = "";
  let index = 0;
  while (index < raw.length) {
    const first = raw.charCodeAt(index);
    if (first < 0x80 || first > 0xff) {
      // plain ASCII, or already a character rather than a byte
      text += raw[index];
      index += 1;
      continue;
    }
    const following = first >= 0xf0 && first <= 0xf4 ? 3 : first >= 0xe0 && first <= 0xef ? 2 : first >= 0xc2 && first <= 0xdf ? 1 : 0;
    if (following === 0 || index + following >= raw.length) {
      index += 1;
      continue;
    }
    let codePoint = first & (following === 1 ? 0x1f : following === 2 ? 0x0f : 0x07);
    let valid = true;
    for (let step = 1; step <= following; step += 1) {
      const next = raw.charCodeAt(index + step);
      if ((next & 0xc0) !== 0x80 || next > 0xff) {
        valid = false;
        break;
      }
      codePoint = (codePoint << 6) | (next & 0x3f);
    }
    const tooSmall = (following === 2 && codePoint < 0x800) || (following === 3 && codePoint < 0x10000);
    const notACharacter = codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff);
    if (!valid || tooSmall || notACharacter) {
      index += 1;
      continue;
    }
    text += String.fromCodePoint(codePoint);
    index += following + 1;
  }
  return text;
}

/**
 * One syllable as it is shown. The score program joins two syllables on one note with "~"
 * ("つ~ね") and writes a held sound with a space ("く ー"); neither mark is part of the words.
 */
export function cleanLyricSyllable(text: string): string {
  // eslint-disable-next-line no-control-regex
  // (| and [ ] are marks of the score that got into the words of a few songs)
  return text.replace(/[~|[\]\s\u3000\u0000-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, "");
}

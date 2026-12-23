/** Names of notes: ドレミ for what is sung (fixed: ド is always C), letters for chord roots. */

/** The seven plain notes in the order of fifths, from F: each step to the right is a fifth up. */
const SOLFA_BY_FIFTHS = ["ファ", "ド", "ソ", "レ", "ラ", "ミ", "シ"];
const LETTERS_BY_FIFTHS = ["F", "C", "G", "D", "A", "E", "B"];
/** How far below the key's tonic (in fifths) the spelling still goes: down to the flat third. */
const FIFTHS_BELOW = 3;

/**
 * Where a pitch sits on the line of fifths (C = 0, G = 1, F = -1, B♭ = -2 …), spelled as the
 * key asks for: `fifths` is the number of sharps (or, negative, flats) of the key signature. A
 * window of twelve fifths around the key holds each pitch once, with the usual accidentals
 * (B♭ in F major, but C♯ — not D♭ — as the raised seventh of D minor).
 */
function fifthsOf(noteNumber: number, fifths: number) {
  const pitchClass = ((Math.round(noteNumber) % 12) + 12) % 12;
  const lowest = fifths - FIFTHS_BELOW;
  // a fifth is seven semitones, and seven is its own inverse modulo twelve
  const place = (pitchClass * 7) % 12;
  return lowest + ((((place - lowest) % 12) + 12) % 12);
}

function spell(noteNumber: number, fifths: number, names: string[]) {
  const place = fifthsOf(noteNumber, fifths) + 1;
  const accidentals = Math.floor(place / 7);
  const name = names[((place % 7) + 7) % 7];
  return name + (accidentals > 0 ? "♯".repeat(accidentals) : "♭".repeat(-accidentals));
}

/** ド, レ, ファ♯, シ♭ … */
export function solfaName(noteNumber: number, fifths = 0) {
  return spell(noteNumber, fifths, SOLFA_BY_FIFTHS);
}

/** C, D, F♯, B♭ … */
export function letterName(noteNumber: number, fifths = 0) {
  return spell(noteNumber, fifths, LETTERS_BY_FIFTHS);
}

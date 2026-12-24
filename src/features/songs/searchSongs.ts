import { SongManifestItem } from "../../domain/manifest";
import {
  expandRuby,
  foldKanaMarks,
  kanjiNumbersToArabic,
  normalizeSearchText,
  parseSearchQuery,
} from "../../domain/searchText";

type SearchEntry = { exact: string[]; loose: string[]; titles: string[] };

const MIN_ABBREVIATION = 3;

// Built once per song: the list object stays the same while the user types.
const entries = new WeakMap<SongManifestItem, SearchEntry>();

function entryOf(song: SongManifestItem): SearchEntry {
  const known = entries.get(song);
  if (known) {
    return known;
  }
  const yearLabel = song.yearLabel ?? "";
  const titles = [song.title, ...(song.titleRuby ? expandRuby(song.titleRuby) : [])];
  const texts = [
    song.id,
    ...titles,
    yearLabel,
    kanjiNumbersToArabic(yearLabel),
    ...(song.credits ?? []),
    ...(song.searchKana ?? []),
  ];
  const exact = [...new Set(texts.map(normalizeSearchText))].filter((text) => text.length > 0);
  const entry = {
    exact,
    loose: [...new Set(exact.map(foldKanaMarks))],
    titles: [...new Set(titles.map((title) => foldKanaMarks(normalizeSearchText(title))))],
  };
  entries.set(song, entry);
  return entry;
}

/** Whether the letters appear in this order, from the first letter of the title ("ともとわ"). */
function abbreviates(letters: string, title: string): boolean {
  if (letters.length < MIN_ABBREVIATION || letters[0] !== title[0]) {
    return false;
  }
  let from = 0;
  for (const letter of letters) {
    from = title.indexOf(letter, from) + 1;
    if (from === 0) {
      return false;
    }
  }
  return true;
}

/**
 * The songs in which every word of the query is found: in the title (as written, in hiragana or
 * half converted), the year, the people or the id. When nothing matches as typed, voicing marks
 * and small kana are ignored ("みやこそ" while typing "みやこぞ"); when there is still nothing, the
 * query is read as a shortened title.
 */
export function filterSongsByQuery(songs: SongManifestItem[], query: string) {
  const words = parseSearchQuery(query);
  if (words.length === 0) {
    return songs;
  }
  const matching = (kind: keyof SearchEntry, wanted: string[]) =>
    songs.filter((song) => wanted.every((word) => entryOf(song)[kind].some((text) => text.includes(word))));

  const exact = matching("exact", words);
  if (exact.length > 0) {
    return exact;
  }
  const folded = words.map(foldKanaMarks);
  const loose = matching("loose", folded);
  if (loose.length > 0) {
    return loose;
  }
  const letters = folded.join("");
  return songs.filter((song) => entryOf(song).titles.some((title) => abbreviates(letters, title)));
}

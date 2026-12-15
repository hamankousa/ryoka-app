import { SongManifestItem } from "../../domain/manifest";
import { filterSongsByQuery } from "./searchSongs";
import {
  buildYearKeyOptions,
  ERA_ORDER,
  EraFilter,
  EraKey,
  filterSongsByYearDecade,
  getEraKey,
  getEraLabel,
  getSongYearKey,
  getYearDecadeStartFromYearKey,
} from "./yearFilters";

export type SongSearchFilters = {
  query: string;
  era: EraFilter;
  /** First year of a 10-year range (1, 11, 21, ...). Only used when the era has many years. */
  decade: number | null;
  yearKey: string | null;
};

export const EMPTY_SONG_SEARCH_FILTERS: SongSearchFilters = {
  query: "",
  era: "all",
  decade: null,
  yearKey: null,
};

/** More year chips than this and the user picks a 10-year range first. */
export const MAX_YEAR_CHIPS_WITHOUT_DECADE = 12;

export type EraGroup = { key: EraKey; label: string; songs: SongManifestItem[] };

export function groupSongsByEra(songs: SongManifestItem[]): EraGroup[] {
  const groups = new Map<EraKey, SongManifestItem[]>();
  for (const song of songs) {
    const key = getEraKey(song.id);
    const list = groups.get(key);
    if (list) {
      list.push(song);
    } else {
      groups.set(key, [song]);
    }
  }
  return ERA_ORDER.map((key) => ({ key, label: getEraLabel(key), songs: groups.get(key) ?? [] })).filter(
    (group) => group.songs.length > 0
  );
}

export function hasActiveSongSearchFilters(filters: SongSearchFilters): boolean {
  return filters.query.trim().length > 0 || filters.era !== "all" || filters.decade !== null || filters.yearKey !== null;
}

/** "昭和21〜30年" */
export function formatDecadeLabel(era: EraKey, start: number): string {
  return `${getEraLabel(era)}${start}〜${start + 9}年`;
}

/** "s23" -> "昭和23年" (falls back to the raw key). */
export function formatYearLabel(yearKey: string): string {
  const match = yearKey.match(/^([mtshr])(\d{1,3})$/i);
  if (!match) {
    return yearKey;
  }
  return `${getEraLabel(match[1].toLowerCase() as EraKey)}${Number(match[2])}年`;
}

/**
 * Everything the search screen shows for a set of filters: the chip options for the
 * chosen era, the matching songs and the songs grouped by era. Decade/year values that
 * do not belong to the chosen era are dropped (see `filters` in the result).
 */
export function buildSongSearchView(songs: SongManifestItem[], input: SongSearchFilters) {
  const eraSongs = input.era === "all" ? songs : songs.filter((song) => getEraKey(song.id) === input.era);
  const yearKeyOptions = buildYearKeyOptions(eraSongs, input.era);
  const requiresDecadeStep = yearKeyOptions.length > MAX_YEAR_CHIPS_WITHOUT_DECADE;

  const decadeSet = new Set<number>();
  for (const yearKey of yearKeyOptions) {
    const start = getYearDecadeStartFromYearKey(yearKey);
    if (start !== null) {
      decadeSet.add(start);
    }
  }
  const decadeOptions = [...decadeSet].sort((left, right) => left - right);

  const decade = requiresDecadeStep && input.decade !== null && decadeOptions.includes(input.decade) ? input.decade : null;
  const visibleYearKeyOptions = !requiresDecadeStep
    ? yearKeyOptions
    : decade === null
      ? []
      : yearKeyOptions.filter((yearKey) => getYearDecadeStartFromYearKey(yearKey) === decade);
  const yearKey = input.yearKey !== null && visibleYearKeyOptions.includes(input.yearKey) ? input.yearKey : null;

  let results = filterSongsByQuery(eraSongs, input.query);
  if (decade !== null) {
    results = filterSongsByYearDecade(results, decade);
  }
  if (yearKey !== null) {
    results = results.filter((song) => getSongYearKey(song.id) === yearKey);
  }

  return {
    filters: { ...input, decade, yearKey } as SongSearchFilters,
    yearKeyOptions,
    requiresDecadeStep,
    decadeOptions,
    visibleYearKeyOptions,
    results,
    groups: groupSongsByEra(results),
  };
}

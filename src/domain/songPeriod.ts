/**
 * What the tunes of each period are made of, for choosing chords that suit the time a song was
 * written in. The numbers are counted from the melodies of 127 songs (1907-2020): how much of
 * the time each note of the scale sounds. Nobody wrote down which chords went with the older
 * songs, so this says only which notes a period used and which it left out.
 */

const FIRST_YEARS: Record<string, number> = { m: 1868, t: 1912, s: 1926, h: 1989, r: 2019 };

/** The year a song was written, from its id (m45 is 明治45年: 1912). Null for songs without one. */
export function songYear(songId: string): number | null {
  const match = songId.match(/^([mtshr])(\d{1,2})[a-z]?$/i);
  const count = match ? Number(match[2]) : 0;
  return match && count > 0 ? FIRST_YEARS[match[1].toLowerCase()] + count - 1 : null;
}

/** The first song in minor (大正5年). Every song before it is in major. */
export const FIRST_MINOR_YEAR = 1916;

/** Percent of the time, by steps above the tonic. The other notes of the scale never get rare. */
type NoteUse = Record<number, number>;

/** In major, fa and ti; in minor, the fourth and the seventh note (as in A minor: D and G). */
const EVERY_PERIOD = { major: { 5: 4.2, 11: 4.3 } as NoteUse, minor: { 5: 6.4, 10: 3.0 } as NoteUse };

/**
 * The same by period. A period with few songs in a mode is pulled toward the average of all
 * songs (as if it had two average songs more): two songs do not make a habit.
 */
const PERIODS: Array<{ until: number; major: NoteUse; minor: NoteUse }> = [
  { until: 1912, major: { 5: 2.0, 11: 1.4 }, minor: EVERY_PERIOD.minor }, // no minor song yet
  { until: 1926, major: { 5: 3.3, 11: 3.2 }, minor: { 5: 2.1, 10: 1.0 } },
  { until: 1945, major: { 5: 2.3, 11: 2.5 }, minor: { 5: 3.8, 10: 1.7 } },
  { until: 1965, major: { 5: 6.0, 11: 3.0 }, minor: { 5: 7.3, 10: 2.6 } },
  { until: 1988, major: { 5: 5.3, 11: 6.4 }, minor: { 5: 6.9, 10: 3.7 } },
  { until: 2003, major: { 5: 4.4, 11: 6.0 }, minor: { 5: 10.8, 10: 4.5 } },
  { until: Number.POSITIVE_INFINITY, major: { 5: 5.4, 11: 5.6 }, minor: { 5: 10.3, 10: 6.1 } },
];

/**
 * How much more (above 0) or less (below 0) a note is used than in the songs of all periods.
 * Half of it is the habit of the period, half the song itself: a song of 1998 written on the
 * five notes of the old ones is treated much like them.
 * `songUse` is the percent of the time the note sounds in the song.
 */
export function noteLeaning(year: number, minor: boolean, step: number, songUse: number): number {
  const mode = minor ? "minor" : "major";
  const usual = EVERY_PERIOD[mode][step];
  if (usual === undefined) {
    return 0;
  }
  const period = PERIODS.find(({ until }) => year <= until)![mode][step];
  const against = (use: number) => Math.log((use + 1) / (usual + 1));
  return (against(period) + against(songUse)) / 2;
}

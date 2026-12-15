/** Deterministic "song of the day": same song all day (local time), different on other days. */
export function pickSongOfTheDay<T extends { id: string }>(songs: T[], now: Date): T | null {
  if (songs.length === 0) {
    return null;
  }
  const dayNumber = Math.floor(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000
  );
  // simple integer hash so neighbouring days do not pick neighbouring songs
  let hash = dayNumber;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash ^= hash >>> 16;
  return songs[Math.abs(hash) % songs.length];
}

/**
 * Orders song ids such as "m45", "t02", "h26". They are plain ASCII, so an ordinary comparison
 * gives the same order as localeCompare(…, "ja"). That one is very slow on Android (Hermes asks
 * the system for the Japanese rules on every comparison); sorting the saved songs with it on
 * each download notice kept the app busy while downloading.
 */
export function compareSongIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

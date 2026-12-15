/**
 * What plays after the current song, in the order the player will play it.
 * With "repeat all" the list wraps around to the start, as music apps show it.
 */
export function upcomingQueue<T>(
  queue: readonly T[],
  currentIndex: number,
  options: { wrap?: boolean; limit?: number } = {}
): Array<{ item: T; index: number }> {
  const limit = options.limit ?? 50;
  if (queue.length === 0 || currentIndex < 0) {
    return [];
  }
  const result: Array<{ item: T; index: number }> = [];
  for (let index = currentIndex + 1; index < queue.length && result.length < limit; index += 1) {
    result.push({ item: queue[index], index });
  }
  if (options.wrap) {
    for (let index = 0; index < currentIndex && result.length < limit; index += 1) {
      result.push({ item: queue[index], index });
    }
  }
  return result;
}

import { useCallback, useRef } from "react";

/**
 * Gives each row the same handler function on every render, one per key, which always runs
 * the handler from the latest render. Song rows are memoized, but a new `() => …` on every
 * render made all 152 rows redraw whenever the list did (e.g. on each download notice).
 *
 *   const stable = useStableHandlers();
 *   <SongRow onPress={stable(`play-${song.id}`, () => play(song))} />
 */
export function useStableHandlers() {
  const latest = useRef(new Map<string, () => void>());
  const wrappers = useRef(new Map<string, () => void>());

  return useCallback((key: string, handler: () => void) => {
    latest.current.set(key, handler);
    let wrapper = wrappers.current.get(key);
    if (!wrapper) {
      wrapper = () => latest.current.get(key)?.();
      wrappers.current.set(key, wrapper);
    }
    return wrapper;
  }, []);
}

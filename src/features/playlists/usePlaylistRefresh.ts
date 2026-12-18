import { useEffect, useRef } from "react";

import { useIsFocusedSafe } from "../../ui/navigation/useIsFocusedSafe";
import { playlistRepository } from "./playlistRepository";

/**
 * Re-reads the playlists whenever the screen comes back into view, and whenever a playlist is
 * changed anywhere in the app (a song added from the "…" menu, a playlist deleted elsewhere).
 * Tab screens stay mounted while hidden, so reading once on mount would keep old contents.
 * `key` (e.g. the playlist id) reads again when it changes.
 */
export function usePlaylistRefresh(reload: () => void, key?: string) {
  const focused = useIsFocusedSafe();
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    if (focused) {
      reloadRef.current();
    }
  }, [focused, key]);

  useEffect(() => playlistRepository.subscribe(() => reloadRef.current()), []);
}

import { useEffect, useState } from "react";

import { recentlyPlayedRepository } from "./recentlyPlayed";

/** Song ids played most recently first; updates live while the app is open. */
export function useRecentlyPlayed(enabled = true) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let mounted = true;
    void recentlyPlayedRepository.list().then((list) => {
      if (mounted) {
        setIds(list);
      }
    });
    const unsubscribe = recentlyPlayedRepository.subscribe((list) => {
      if (mounted) {
        setIds(list);
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [enabled]);
  return ids;
}

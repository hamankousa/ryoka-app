import { useEffect, useState } from "react";

import { UsableOfflineFiles } from "../offline/offlineRepo";
import { downloadService } from "./downloadService";

/**
 * The saved files of a song that are really on the phone (null: none, or not known yet).
 * Read again when `savedKey` changes (pass something that changes when the song is saved
 * again or deleted, such as its entry's `downloadedAt`).
 */
export function useUsableOfflineFiles(songId: string | null | undefined, savedKey: unknown) {
  const [files, setFiles] = useState<UsableOfflineFiles | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!songId) {
      setFiles(null);
      return;
    }
    downloadService.getUsableOfflineFiles(songId).then(
      (next) => {
        if (mounted) {
          setFiles(next);
        }
      },
      () => {
        if (mounted) {
          setFiles(null);
        }
      }
    );
    return () => {
      mounted = false;
    };
  }, [songId, savedKey]);

  // a different song's files never show while the new ones are being looked up
  return files && files.songId === songId ? files : null;
}

import { useMemo, useState } from "react";
import { Platform } from "react-native";

import { SongManifestItem } from "../../domain/manifest";
import { downloadService } from "../../features/download/downloadService";
import { hasSongUpdate } from "../../features/download/updateDetection";
import { useSongLibraryState } from "../../features/songs/useSongLibraryState";
import { ActionSheet } from "../ios/ActionSheet";
import { HeaderButton } from "../ios/Screen";
import { useSingleFlight } from "../hooks/useSingleFlight";
import { startBulkDownload } from "./startBulkDownload";

type Props = {
  /** testID prefix: `${prefix}-bulk-menu`, `${prefix}-bulk-download`, ... */
  testIDPrefix: string;
  songs: SongManifestItem[];
  /** Label for what will be downloaded, e.g. "表示中の 152 曲". */
  scopeLabel: string;
  /** Re-render trigger: download snapshot from useSongLibraryState. */
  downloadSnapshot: unknown;
};

/**
 * Header button + sheet for downloading many songs at once (apps only; the web
 * version cannot store files). Keeps three rarely used buttons out of the list.
 */
export function BulkDownloadMenu({ testIDPrefix, songs, scopeLabel, downloadSnapshot }: Props) {
  const [open, setOpen] = useState(false);
  // queuing many songs takes a moment; a second tap meanwhile does nothing
  const { busy, run } = useSingleFlight();
  const ids = useMemo(() => songs.map((song) => song.id), [songs]);
  // the percentage moves only while the sheet is open; the list around it is not redrawn for it
  const { downloadSnapshot: liveSnapshot, offlineEntries } = useSongLibraryState({ withProgress: open });
  const progress = useMemo(
    () => downloadService.getBulkDownloadProgress(ids),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [downloadSnapshot, liveSnapshot, ids]
  );

  // saved and up to date (an old save that needs fetching again does not count)
  const savedCount = useMemo(
    () =>
      songs.filter((song) => {
        const entry = offlineEntries[song.id];
        return entry ? !hasSongUpdate(song, entry) : false;
      }).length,
    [songs, offlineEntries]
  );

  if (Platform.OS === "web" || songs.length === 0) {
    return null;
  }

  const active = progress.downloading + progress.queued;
  const allSaved = savedCount === songs.length;
  // Before anything was started there are no jobs, so count what is already saved instead
  // (the old line read "完了 0 / 0 曲").
  const summary =
    active > 0
      ? `ダウンロード中 ${active}件 · 完了 ${progress.completed} · 失敗 ${progress.failed}（${progress.progress}%）`
      : `ダウンロード済み ${savedCount} / ${songs.length} 曲${progress.failed > 0 ? ` · 失敗 ${progress.failed}` : ""}`;

  return (
    <>
      <HeaderButton
        testID={`${testIDPrefix}-bulk-menu`}
        icon="download"
        accessibilityLabel="まとめてダウンロード"
        onPress={() => setOpen(true)}
      />
      <ActionSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="まとめてダウンロード"
        subtitle={`${scopeLabel}\n${summary}`}
        groups={[
          [
            {
              key: "all",
              label: allSaved ? "すべてダウンロード済み" : `${scopeLabel}をダウンロード`,
              icon: "download",
              disabled: allSaved || busy,
              testID: `${testIDPrefix}-bulk-download`,
              onPress: () => void run(() => startBulkDownload(() => downloadService.downloadSongsBulk(songs))),
            },
            {
              key: "retry",
              label: "失敗した曲を再試行",
              icon: "refresh",
              disabled: progress.failed === 0 || busy,
              testID: `${testIDPrefix}-bulk-retry`,
              onPress: () => void run(() => startBulkDownload(() => downloadService.retryFailedBulkDownloads(songs))),
            },
          ],
          [
            {
              key: "cancel",
              label: "すべて中止",
              icon: "cancel",
              destructive: true,
              disabled: active === 0,
              testID: `${testIDPrefix}-bulk-cancel`,
              onPress: () => downloadService.cancelBulkDownloads(ids),
            },
          ],
        ]}
      />
    </>
  );
}

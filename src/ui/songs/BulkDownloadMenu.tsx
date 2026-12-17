import { useMemo, useState } from "react";
import { Platform } from "react-native";

import { SongManifestItem } from "../../domain/manifest";
import { downloadService } from "../../features/download/downloadService";
import { useSongLibraryState } from "../../features/songs/useSongLibraryState";
import { ActionSheet } from "../ios/ActionSheet";
import { HeaderButton } from "../ios/Screen";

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
  const ids = useMemo(() => songs.map((song) => song.id), [songs]);
  // the percentage moves only while the sheet is open; the list around it is not redrawn for it
  const { downloadSnapshot: liveSnapshot } = useSongLibraryState({ withProgress: open });
  const progress = useMemo(
    () => downloadService.getBulkDownloadProgress(ids),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [downloadSnapshot, liveSnapshot, ids]
  );

  if (Platform.OS === "web" || songs.length === 0) {
    return null;
  }

  const active = progress.downloading + progress.queued;
  const summary =
    active > 0
      ? `ダウンロード中 ${active}件 · 完了 ${progress.completed} · 失敗 ${progress.failed}（${progress.progress}%）`
      : `完了 ${progress.completed} / ${progress.total} 曲${progress.failed > 0 ? ` · 失敗 ${progress.failed}` : ""}`;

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
              label: `${scopeLabel}をダウンロード`,
              icon: "download",
              testID: `${testIDPrefix}-bulk-download`,
              onPress: () => void downloadService.downloadSongsBulk(songs),
            },
            {
              key: "retry",
              label: "失敗した曲を再試行",
              icon: "refresh",
              disabled: progress.failed === 0,
              testID: `${testIDPrefix}-bulk-retry`,
              onPress: () => void downloadService.retryFailedBulkDownloads(songs),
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

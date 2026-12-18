import * as ExpoRouter from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "../../src/ui/fonts/Text";

import { SongManifestItem } from "../../src/domain/manifest";
import { downloadService } from "../../src/features/download/downloadService";
import { OfflineEntry } from "../../src/features/offline/offlineRepo";
import { playSongWithQueue } from "../../src/features/player/globalPlayer";
import { AudioSource } from "../../src/features/player/playerStore";
import { playlistRepository } from "../../src/features/playlists/playlistRepository";
import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { loadSongs } from "../../src/features/songs/loadSongs";
import { useSongLibraryState } from "../../src/features/songs/useSongLibraryState";
import { compareSongIds } from "../../src/domain/songIdOrder";
import { useIsFocusedSafe } from "../../src/ui/navigation/useIsFocusedSafe";
import { createManifestRepository } from "../../src/infra/manifestRepository";
import { IconifyIcon } from "../../src/ui/icons/IconifyIcon";
import { ActionSheet } from "../../src/ui/ios/ActionSheet";
import { useRecentlyPlayed } from "../../src/features/history/useRecentlyPlayed";
import { resolveSongIds } from "../../src/features/songs/shelves";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { SongCard } from "../../src/ui/songs/SongCard";
import { ICON_ROW_SEPARATOR_INSET, ListRow } from "../../src/ui/ios/ListRow";
import { Screen } from "../../src/ui/ios/Screen";
import { Tappable } from "../../src/ui/ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../../src/ui/ios/typography";
import { LoadingPulse } from "../../src/ui/loading/LoadingPulse";
import { SongActionSheet } from "../../src/ui/songs/SongActionSheet";
import { usePlayChoice } from "../../src/ui/songs/PlayChoice";
import { SONG_ROW_SEPARATOR_INSET, SongRow } from "../../src/ui/songs/SongRow";
import { startBulkDownload } from "../../src/ui/songs/startBulkDownload";
import { useSingleFlight } from "../../src/ui/hooks/useSingleFlight";
import { useStableHandlers } from "../../src/ui/hooks/useStableHandlers";

const manifestRepository = createManifestRepository({});

type ExpoRouterModule = {
  router?: typeof ExpoRouter.router;
  useFocusEffect?: (effect: () => void | (() => void)) => void;
};

/** Reads the router lazily so the screen still renders in tests that mock expo-router. */
function navigate(href: string) {
  (ExpoRouter as ExpoRouterModule).router?.push(href as never);
}

function useMountEffect(effect: () => void | (() => void)) {
  useEffect(effect, [effect]);
}

/** Re-runs when the tab comes back into view (falls back to on-mount outside a navigator). */
const useFocusEffectSafe = (ExpoRouter as ExpoRouterModule).useFocusEffect ?? useMountEffect;

function sumEntrySize(entry: OfflineEntry | null | undefined) {
  if (!entry?.sizes) {
    return 0;
  }
  return Object.values(entry.sizes).reduce<number>((total, value) => total + (value ?? 0), 0);
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  if (value < 1024 * 1024) {
    return `${Math.max(1, Math.round(value / 1024))} KB`;
  }
  if (value < 1024 * 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

type AttentionItem = {
  songId: string;
  song: SongManifestItem | null;
  /** Row title when there is no song (the "順番待ち" summary row). */
  title?: string;
  label: string;
  canRetry: boolean;
  canCancel: boolean;
  /** For the summary row: the waiting songs its 中止 button stops. */
  cancelSongIds?: string[];
};

const QUEUED_ROW_ID = "queued";

export default function LibraryTabScreen() {
  const { palette } = useAppSettings();
  // hidden tabs stay mounted; they need not redraw for downloads until shown again
  const focused = useIsFocusedSafe();
  // Not every progress step: during a bulk download that redrew the whole screen several
  // times a second. It is redrawn as songs start and finish, which is often enough.
  const library = useSongLibraryState({ active: focused });
  const playChoice = usePlayChoice();
  // song rows and cards are memoized: give them the same handlers on every render
  const stable = useStableHandlers();
  // queuing many songs takes a moment; a second tap meanwhile does nothing
  const bulkAction = useSingleFlight();
  const isWeb = Platform.OS === "web";
  const [songs, setSongs] = useState<SongManifestItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playlistCount, setPlaylistCount] = useState<number | null>(null);
  const [menuSong, setMenuSong] = useState<SongManifestItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function run() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const manifest = await loadSongs(manifestRepository);
        if (mounted) {
          setSongs(manifest.songs);
        }
      } catch (error) {
        if (mounted) {
          setErrorMessage(error instanceof Error ? error.message : "ライブラリの読み込みに失敗しました。");
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }
    void run();
    return () => {
      mounted = false;
    };
  }, []);

  const refreshPlaylistCount = useCallback(() => {
    let active = true;
    playlistRepository
      .listPlaylists()
      .then((list) => {
        if (active) {
          setPlaylistCount(list.length);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useFocusEffectSafe(refreshPlaylistCount);

  const songsById = useMemo(() => new Map(songs.map((song) => [song.id, song] as const)), [songs]);

  // Songs that are downloading, failed or were stopped: shown with a retry / stop button.
  const attentionItems = useMemo<AttentionItem[]>(() => {
    const ids = new Set<string>([
      ...Object.keys(library.downloadMetas),
      ...library.downloadSnapshot.jobs.map((job) => job.songId),
    ]);
    const items: AttentionItem[] = [];
    // waiting songs make one row, not one each (a bulk download queues all 152)
    const queuedIds: string[] = [];
    for (const songId of ids) {
      const song = songsById.get(songId) ?? null;
      const job = downloadService.getJobBySongId(library.downloadSnapshot, songId);
      const meta = library.downloadMetas[songId] ?? null;
      if (job?.status === "queued") {
        queuedIds.push(songId);
        continue;
      }
      const active = Boolean(job && (job.status === "downloading" || job.status === "retrying"));
      if (active && job) {
        items.push({
          songId,
          song,
          label: "ダウンロード中",
          canRetry: false,
          canCancel: true,
        });
      } else if (meta && (meta.status === "failed" || meta.status === "cancelled")) {
        items.push({
          songId,
          song,
          label:
            meta.status === "cancelled"
              ? "中止しました"
              : meta.interrupted
                ? "途中で止まりました"
                : "ダウンロードできませんでした",
          canRetry: Boolean(song),
          canCancel: false,
        });
      }
    }
    items.sort((left, right) => compareSongIds(left.songId, right.songId));
    if (queuedIds.length > 0) {
      items.push({
        songId: QUEUED_ROW_ID,
        song: null,
        title: "順番待ち",
        label: `${queuedIds.length}曲がダウンロードを待っています`,
        canRetry: false,
        canCancel: true,
        cancelSongIds: queuedIds,
      });
    }
    return items;
  }, [library.downloadMetas, library.downloadSnapshot, songsById]);

  const attentionIds = useMemo(() => new Set(attentionItems.map((item) => item.songId)), [attentionItems]);

  const downloadedEntries = useMemo(
    () =>
      Object.values(library.offlineEntries)
        .filter((entry) => !attentionIds.has(entry.songId))
        .sort((left, right) => compareSongIds(left.songId, right.songId)),
    [attentionIds, library.offlineEntries],
  );
  const downloadedSongs = useMemo(
    () =>
      downloadedEntries
        .map((entry) => songsById.get(entry.songId))
        .filter((song): song is SongManifestItem => Boolean(song)),
    [downloadedEntries, songsById],
  );
  // Saved files whose song is no longer in the song list: can only be deleted.
  const orphanEntries = useMemo(
    () => (songs.length > 0 ? downloadedEntries.filter((entry) => !songsById.has(entry.songId)) : []),
    [downloadedEntries, songs.length, songsById],
  );
  const totalSize = useMemo(
    () => formatBytes(Object.values(library.offlineEntries).reduce((sum, entry) => sum + sumEntrySize(entry), 0)),
    [library.offlineEntries],
  );

  const allSongIds = useMemo(() => songs.map((song) => song.id), [songs]);
  const bulkProgress = useMemo(
    () => downloadService.getBulkDownloadProgress(allSongIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allSongIds, library.downloadSnapshot],
  );
  const activeCount = bulkProgress.downloading + bulkProgress.queued;
  const bulkSummary =
    activeCount > 0
      ? `ダウンロード中 ${activeCount}曲（全体の${bulkProgress.progress}%）· 保存済み ${bulkProgress.completed}曲`
      : `全${bulkProgress.total}曲のうち ${bulkProgress.completed}曲を保存済み${
          bulkProgress.failed > 0 ? ` · できなかった曲 ${bulkProgress.failed}曲` : ""
        }`;

  const playSong = useCallback(
    async (song: SongManifestItem, source: AudioSource) => {
      try {
        const queue = downloadedSongs.some((item) => item.id === song.id) ? downloadedSongs : [song];
        await playSongWithQueue(queue, song, source, true);
        setPlaybackError(null);
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : "再生に失敗しました。");
      }
    },
    [downloadedSongs],
  );

  const ready = !isLoading && !errorMessage;
  const recentIds = useRecentlyPlayed();
  const recentlyPlayed = useMemo(() => resolveSongIds(recentIds, songs).slice(0, 6), [recentIds, songs]);
  const { width: windowWidth } = useWindowDimensions();
  const gridCardSize = Math.floor((Math.min(windowWidth, 720) - (PAGE_INSET + 4) * 2 - GRID_GAP) / 2);

  return (
    <Screen title="ライブラリ" subtitle="保存した曲とプレイリスト">
      <GroupedSection separatorInset={ICON_ROW_SEPARATOR_INSET}>
        <ListRow
          testID="library-open-playlists"
          title="プレイリスト"
          icon="playlist"
          iconBackground={palette.accent}
          value={playlistCount !== null ? `${playlistCount}` : undefined}
          accessory="chevron"
          onPress={() => navigate("/playlists")}
        />
        <ListRow
          testID="library-open-settings"
          title="設定"
          icon="settings"
          iconBackground={palette.tabInactive}
          accessory="chevron"
          onPress={() => navigate("/settings")}
        />
      </GroupedSection>

      {recentlyPlayed.length > 0 ? (
        <View style={styles.recentWrap} testID="library-recent">
          <Text accessibilityRole="header" style={[styles.recentHeading, { color: palette.textPrimary }]}>
            最近再生した曲
          </Text>
          <View style={styles.grid}>
            {recentlyPlayed.map((song) => (
              <SongCard
                key={song.id}
                testID={`library-recent-${song.id}`}
                song={song}
                size={gridCardSize}
                isCurrent={library.currentSongId === song.id}
                isPlaying={library.currentSongId === song.id && library.isPlaying}
                onPress={stable(`recent-play-${song.id}`, () =>
                  playChoice.ask(
                    { title: song.title, songId: song.id },
                    (source) => void playSongWithQueue(recentlyPlayed, song, source, true),
                  ),
                )}
                onMore={stable(`recent-more-${song.id}`, () => setMenuSong(song))}
              />
            ))}
          </View>
        </View>
      ) : null}

      {isLoading ? (
        <LoadingPulse
          label="ライブラリを読み込み中..."
          accentColor={palette.accent}
          textColor={palette.textPrimary}
          hintColor={palette.textSecondary}
        />
      ) : null}
      {errorMessage ? <Text style={[styles.error, { color: palette.danger }]}>{errorMessage}</Text> : null}
      {playbackError ? (
        <Text style={[styles.error, { color: palette.danger }]}>再生できませんでした: {playbackError}</Text>
      ) : null}

      {ready && isWeb ? (
        <GroupedSection
          header="ダウンロード"
          footer="ウェブ版では曲を端末に保存できません。電波がない場所でも聴きたいときは、スマホのアプリ版をお使いください。"
        >
          {null}
        </GroupedSection>
      ) : null}

      {ready && !isWeb && attentionItems.length > 0 ? (
        <GroupedSection header="ダウンロード中・やり直しが必要な曲">
          {attentionItems.map((item) => (
            <ListRow
              key={item.songId}
              testID={`library-attention-${item.songId}`}
              title={item.song?.title ?? item.title ?? item.songId}
              subtitle={item.label}
              accessory={
                item.canRetry || item.canCancel ? (
                  <Tappable
                    testID={`library-${item.canCancel ? "cancel" : "retry"}-${item.songId}`}
                    accessibilityLabel={`${item.song?.title ?? item.title ?? item.songId}を${item.canCancel ? "中止" : "再試行"}`}
                    style={styles.inlineButton}
                    onPress={() => {
                      if (item.cancelSongIds) {
                        downloadService.cancelBulkDownloads(item.cancelSongIds);
                      } else if (item.canCancel) {
                        downloadService.cancelSongDownload(item.songId);
                      } else if (item.song) {
                        void downloadService.retrySongDownload(item.song);
                      }
                    }}
                  >
                    <Text
                      style={[
                        styles.inlineButtonLabel,
                        {
                          color: item.canCancel ? palette.danger : palette.accent,
                        },
                      ]}
                    >
                      {item.canCancel ? "中止" : "再試行"}
                    </Text>
                  </Tappable>
                ) : undefined
              }
            />
          ))}
        </GroupedSection>
      ) : null}

      {ready && !isWeb ? (
        downloadedSongs.length > 0 || orphanEntries.length > 0 ? (
          <GroupedSection
            header={`ダウンロード済み（${downloadedSongs.length + orphanEntries.length}曲）`}
            footer={
              totalSize
                ? `合計 ${totalSize} を使っています。曲を押すと再生、「…」から削除できます。`
                : "曲を押すと再生、「…」から削除できます。"
            }
            separatorInset={SONG_ROW_SEPARATOR_INSET}
          >
            {downloadedSongs.map((song) => {
              const size = formatBytes(sumEntrySize(library.offlineEntries[song.id]));
              return (
                <SongRow
                  key={song.id}
                  song={song}
                  subtitle={[song.yearLabel, size].filter(Boolean).join(" · ") || undefined}
                  isCurrent={library.currentSongId === song.id}
                  isPlaying={library.currentSongId === song.id && library.isPlaying}
                  downloadMark={library.getDownloadMark(song)}
                  onPress={stable(`play-${song.id}`, () =>
                    playChoice.ask({ title: song.title, songId: song.id }, (source) => void playSong(song, source)),
                  )}
                  onMore={stable(`more-${song.id}`, () => setMenuSong(song))}
                />
              );
            })}
            {orphanEntries.map((entry) => (
              <ListRow
                key={entry.songId}
                title={entry.songId}
                subtitle="曲の情報が見つかりません"
                accessory={
                  <Tappable
                    testID={`library-delete-${entry.songId}`}
                    accessibilityLabel={`${entry.songId}を削除`}
                    style={styles.inlineButton}
                    onPress={() => setDeleteTarget(entry.songId)}
                  >
                    <Text style={[styles.inlineButtonLabel, { color: palette.danger }]}>削除</Text>
                  </Tappable>
                }
              />
            ))}
          </GroupedSection>
        ) : attentionItems.length === 0 ? (
          <View style={styles.empty} testID="library-empty">
            <IconifyIcon name="download" size={40} color={palette.textTertiary} />
            <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>まだダウンロードした曲はありません</Text>
            <Text style={[styles.emptyBody, { color: palette.textSecondary }]}>
              「一覧」や「検索」で曲の右にある「…」を押し、「ダウンロード」を選ぶと、電波がない場所でも聴けるようになります。
            </Text>
          </View>
        ) : null
      ) : null}

      {ready && !isWeb && songs.length > 0 ? (
        <GroupedSection header="まとめてダウンロード" footer={bulkSummary}>
          <ListRow
            testID="library-bulk-download-all"
            title={`全${songs.length}曲をダウンロード`}
            icon="download"
            tinted
            disabled={bulkAction.busy}
            onPress={() => void bulkAction.run(() => startBulkDownload(() => downloadService.downloadSongsBulk(songs)))}
          />
          <ListRow
            testID="library-bulk-retry-failed"
            title="できなかった曲を再試行"
            icon="refresh"
            tinted
            disabled={bulkAction.busy}
            onPress={() =>
              void bulkAction.run(() => startBulkDownload(() => downloadService.retryFailedBulkDownloads(songs)))
            }
          />
          <ListRow
            testID="library-bulk-cancel-all"
            title="ダウンロードをすべて中止"
            icon="cancel"
            destructive
            onPress={() => {
              downloadService.cancelBulkDownloads();
            }}
          />
        </GroupedSection>
      ) : null}

      {playChoice.sheet}
      <SongActionSheet
        song={menuSong}
        onClose={() => setMenuSong(null)}
        onPlay={(song, source) => void playSong(song, source)}
        downloadState={menuSong ? library.getDownloadState(menuSong) : null}
      />

      <ActionSheet
        visible={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        testID="library-delete-sheet"
        title="保存した曲を削除しますか？"
        subtitle={deleteTarget ? `${deleteTarget} を端末から削除します。` : undefined}
        groups={[
          [
            {
              key: "delete",
              label: "削除",
              icon: "delete",
              destructive: true,
              testID: "library-delete-confirm",
              onPress: () => {
                if (deleteTarget) {
                  void downloadService
                    .deleteSong(deleteTarget)
                    .then(() => library.refresh())
                    .catch(() => {});
                }
              },
            },
          ],
        ]}
      />
    </Screen>
  );
}

const GRID_GAP = 14;

const styles = StyleSheet.create({
  recentWrap: {
    marginTop: 26,
    paddingHorizontal: PAGE_INSET + 4,
  },
  recentHeading: {
    ...type.title2,
    marginBottom: 10,
  },
  grid: {
    columnGap: GRID_GAP,
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 18,
  },
  error: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 12,
  },
  inlineButton: {
    alignItems: "center",
    justifyContent: "center",
    marginRight: -8,
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH + 12,
    paddingHorizontal: 8,
  },
  inlineButtonLabel: {
    ...type.body,
    fontWeight: "600",
  },
  empty: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: PAGE_INSET * 2,
    paddingVertical: 36,
  },
  emptyTitle: {
    ...type.headline,
    textAlign: "center",
  },
  emptyBody: {
    ...type.subheadline,
    textAlign: "center",
  },
});

import * as ExpoRouter from "expo-router";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Text } from "../../../src/ui/fonts/Text";

import { hasAudioSource, hasScore, SongManifestItem } from "../../../src/domain/manifest";
import { downloadService, SongDownloadMeta } from "../../../src/features/download/downloadService";
import { downloadStatusKey, getSongDownloadState } from "../../../src/features/download/downloadState";
import { OfflineEntry } from "../../../src/features/offline/offlineRepo";
import { playSongWithQueue } from "../../../src/features/player/globalPlayer";
import { AudioSource } from "../../../src/features/player/playerStore";
import { useAppSettings } from "../../../src/features/settings/SettingsContext";
import { loadSongs } from "../../../src/features/songs/loadSongs";
import { createManifestRepository } from "../../../src/infra/manifestRepository";
import { IconifyIcon } from "../../../src/ui/icons/IconifyIcon";
import { IconifyIconName } from "../../../src/ui/icons/iconifyXml";
import { GroupedSection } from "../../../src/ui/ios/GroupedSection";
import { ICON_ROW_SEPARATOR_INSET, ListRow } from "../../../src/ui/ios/ListRow";
import { ActionSheet } from "../../../src/ui/ios/ActionSheet";
import { Screen } from "../../../src/ui/ios/Screen";
import { Tappable } from "../../../src/ui/ios/Tappable";
import { PAGE_INSET, type } from "../../../src/ui/ios/typography";
import { LoadingPulse } from "../../../src/ui/loading/LoadingPulse";
import { SongActionSheet } from "../../../src/ui/songs/SongActionSheet";
import { SongArtwork } from "../../../src/ui/songs/SongArtwork";
import { useSingleFlight } from "../../../src/ui/hooks/useSingleFlight";

const manifestRepository = createManifestRepository({});
const ARTWORK_SIZE = 200;

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return "-";
  }
  if (value < 1024) {
    return `${Math.round(value)} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function sumEntrySize(entry: OfflineEntry | null) {
  if (!entry?.sizes) {
    return 0;
  }
  return Object.values(entry.sizes).reduce((total, value) => total + (value ?? 0), 0);
}

function navigate(href: string) {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  router?.push(href as never);
}

type PlayButtonProps = {
  label: string;
  accessibilityLabel: string;
  icon: IconifyIconName;
  filled: boolean;
  onPress: () => void;
  testID: string;
  disabled?: boolean;
};

/** Wide 50pt button pair under the artwork, like Apple Music's 再生 / シャッフル. */
function PlayButton({ label, accessibilityLabel, icon, filled, onPress, testID, disabled = false }: PlayButtonProps) {
  const { palette } = useAppSettings();
  const foreground = filled ? palette.onAccent ?? "#FFFFFF" : palette.accent;
  return (
    <Tappable
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      feedback="scale"
      style={[
        styles.playButton,
        { backgroundColor: filled ? palette.accent : palette.surfaceStrong },
        disabled && styles.playButtonDisabled,
      ]}
      onPress={onPress}
    >
      <IconifyIcon name={icon} size={20} color={foreground} />
      <Text style={[styles.playButtonLabel, { color: foreground }]}>{label}</Text>
    </Tappable>
  );
}

export default function SongDetailScreen() {
  const { palette } = useAppSettings();
  const params = useLocalSearchParams<{ songId?: string }>();
  const songId = typeof params.songId === "string" ? params.songId : "";
  const [songs, setSongs] = useState<SongManifestItem[]>([]);
  const [song, setSong] = useState<SongManifestItem | null>(null);
  const [offlineEntry, setOfflineEntry] = useState<OfflineEntry | null>(null);
  const [meta, setMeta] = useState<SongDownloadMeta | null>(null);
  const [downloadSnapshot, setDownloadSnapshot] = useState(downloadService.getSnapshot());
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playlistSheetOpen, setPlaylistSheetOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // one download / retry / delete at a time: a quick second tap does nothing
  const { busy: downloadBusy, run: runOnce } = useSingleFlight();

  const runDownloadAction = useCallback(
    (task: () => Promise<unknown>, failure: string) =>
      void runOnce(async () => {
        try {
          await task();
          setActionError(null);
        } catch (error) {
          setActionError(error instanceof Error ? error.message : failure);
        }
      }),
    [runOnce]
  );

  useEffect(() => {
    let mounted = true;
    async function run() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const result = await loadSongs(manifestRepository);
        const target = result.songs.find((item) => item.id === songId) ?? null;
        const [nextOffline, nextMeta] = await Promise.all([
          downloadService.getOfflineEntry(songId),
          downloadService.getSongDownloadMeta(songId),
        ]);
        if (!mounted) {
          return;
        }
        setSongs(result.songs);
        setSong(target);
        setOfflineEntry(nextOffline);
        setMeta(nextMeta);
        if (!target) {
          setErrorMessage("曲が見つかりません。");
        }
      } catch (error) {
        if (!mounted) {
          return;
        }
        setErrorMessage(error instanceof Error ? error.message : "曲情報の読み込みに失敗しました。");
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
  }, [songId]);

  useEffect(() => {
    let lastKey: string | null = null;
    return downloadService.subscribe((snapshot) => {
      setDownloadSnapshot(snapshot);
      // progress alone does not change what is saved: re-read only when a status changes
      const key = downloadStatusKey(snapshot);
      if (key === lastKey) {
        return;
      }
      lastKey = key;
      void (async () => {
        const [nextOffline, nextMeta] = await Promise.all([
          downloadService.getOfflineEntry(songId),
          downloadService.getSongDownloadMeta(songId),
        ]);
        setOfflineEntry(nextOffline);
        setMeta(nextMeta);
      })();
    });
  }, [songId]);

  const activeJob = useMemo(
    () => downloadService.getJobBySongId(downloadSnapshot, songId),
    [downloadSnapshot, songId]
  );
  const downloadState = useMemo(
    () => (song ? getSongDownloadState(song, offlineEntry, activeJob, meta) : null),
    [activeJob, meta, offlineEntry, song]
  );
  const savedSize = useMemo(() => sumEntrySize(offlineEntry), [offlineEntry]);

  const playSong = useCallback(
    async (target: SongManifestItem, source: AudioSource) => {
      try {
        const queue = songs.some((item) => item.id === target.id) ? songs : [target];
        // Always start the song (no pause toggle): this is the "再生" button of the page.
        await playSongWithQueue(queue, target, source, false);
        setPlaybackError(null);
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : "再生に失敗しました。");
      }
    },
    [songs]
  );

  if (isLoading) {
    return (
      <Screen title="曲の詳細" showBack largeTitle={false}>
        <View style={styles.centered}>
          <LoadingPulse
            label="曲情報を読み込み中..."
            accentColor={palette.accent}
            textColor={palette.textPrimary}
            hintColor={palette.textSecondary}
          />
        </View>
      </Screen>
    );
  }

  if (errorMessage || !song || !downloadState) {
    return (
      <Screen title="曲の詳細" showBack largeTitle={false}>
        <View style={styles.centered}>
          <Text style={[styles.error, { color: palette.danger }]}>{errorMessage ?? "曲が見つかりません。"}</Text>
        </View>
      </Screen>
    );
  }

  const credits = song.credits && song.credits.length > 0 ? song.credits.join(" / ") : null;
  const hasVocal = hasAudioSource(song, "vocal");
  const hasPiano = hasAudioSource(song, "piano");
  const isWeb = Platform.OS === "web";

  return (
    <Screen title="曲の詳細" showBack largeTitle={false}>
      <View style={styles.header}>
        <View style={styles.artworkShadow}>
          <SongArtwork songId={song.id} size={ARTWORK_SIZE} large />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.textPrimary }]}>
          {song.title}
        </Text>
        {song.yearLabel ? (
          <Text style={[styles.subline, { color: palette.textSecondary }]}>{song.yearLabel}</Text>
        ) : null}
        {credits ? <Text style={[styles.subline, { color: palette.textSecondary }]}>{credits}</Text> : null}
      </View>

      <View style={styles.playRow}>
        <PlayButton
          testID="song-detail-play-vocal"
          label="再生"
          accessibilityLabel={hasVocal ? "歌で再生" : "歌はありません"}
          icon="play"
          filled
          disabled={!hasVocal}
          onPress={() => void playSong(song, "vocal")}
        />
        <PlayButton
          testID="song-detail-play-piano"
          label="ピアノ"
          accessibilityLabel={hasPiano ? "ピアノで再生" : "ピアノはありません"}
          icon="sourcePiano"
          filled={false}
          disabled={!hasPiano}
          onPress={() => void playSong(song, "piano")}
        />
      </View>
      {!hasVocal || !hasPiano ? (
        <Text style={[styles.inlineError, { color: palette.textSecondary }]} testID="song-detail-missing-audio">
          {!hasVocal && !hasPiano
            ? "この曲には音源（歌・ピアノ）がありません。"
            : !hasVocal
              ? "この曲には歌の音源がありません。"
              : "この曲にはピアノの音源がありません。"}
        </Text>
      ) : null}
      {playbackError ? (
        <Text style={[styles.inlineError, { color: palette.danger }]}>再生できませんでした: {playbackError}</Text>
      ) : null}

      <GroupedSection separatorInset={ICON_ROW_SEPARATOR_INSET}>
        {hasAudioSource(song, "transcribed") ? (
          <ListRow
            title="耳コピで再生"
            subtitle="楽譜と歌の録音から機械が作った旋律（まちがいを含みます）"
            subtitleLines={2}
            icon="musicNote"
            testID="song-detail-play-transcribed"
            onPress={() => void playSong(song, "transcribed")}
          />
        ) : null}
        <ListRow
          title="歌詞を見る"
          icon="lyrics"
          accessory="chevron"
          testID="song-detail-lyrics"
          onPress={() => navigate(`/lyrics/${song.id}`)}
        />
        {hasScore(song) ? (
          <ListRow
            title="楽譜を見る"
            icon="score"
            accessory="chevron"
            testID="song-detail-score"
            onPress={() => navigate(`/score/${song.id}`)}
          />
        ) : (
          <ListRow title="楽譜" icon="score" value="ありません" disabled testID="song-detail-score" />
        )}
      </GroupedSection>

      <GroupedSection>
        <ListRow
          title="プレイリストに追加"
          icon="addToList"
          tinted
          testID="song-detail-add-to-playlist"
          onPress={() => setPlaylistSheetOpen(true)}
        />
      </GroupedSection>

      <GroupedSection
        header="ダウンロード"
        footer={
          isWeb
            ? "ダウンロードはスマホのアプリでだけ使えます。"
            : "ダウンロードしておくと、電波がない場所でも再生・歌詞・楽譜が使えます。"
        }
      >
        {!isWeb ? <ListRow title="状態" value={downloadState.badge} testID="song-detail-download-state" /> : null}
        {!isWeb && savedSize > 0 ? <ListRow title="保存している容量" value={formatBytes(savedSize)} /> : null}
        {!isWeb && (actionError ?? meta?.error) ? (
          <ListRow title="エラー" subtitle={actionError ?? meta?.error} subtitleLines={4} />
        ) : null}
        {!isWeb && downloadState.canDownload ? (
          <ListRow
            title={downloadState.badge === "更新あり" ? "最新版をダウンロード" : "ダウンロード"}
            icon="download"
            tinted
            testID="song-detail-download"
            disabled={downloadBusy}
            onPress={() => runDownloadAction(() => downloadService.downloadSong(song), "ダウンロードを始められませんでした。")}
          />
        ) : null}
        {!isWeb && downloadState.canRetry ? (
          <ListRow
            title="再試行"
            icon="refresh"
            tinted
            testID="song-detail-retry"
            accessibilityLabel="ダウンロードを再試行"
            disabled={downloadBusy}
            onPress={() =>
              runDownloadAction(() => downloadService.retrySongDownload(song), "ダウンロードを始められませんでした。")
            }
          />
        ) : null}
        {!isWeb && downloadState.canCancel ? (
          <ListRow
            title="中止"
            icon="cancel"
            tinted
            testID="song-detail-cancel"
            accessibilityLabel="ダウンロードを中止"
            onPress={() => downloadService.cancelSongDownload(song.id)}
          />
        ) : null}
        {!isWeb && downloadState.canDelete ? (
          <ListRow
            title="削除"
            icon="delete"
            destructive
            testID="song-detail-delete"
            accessibilityLabel="ダウンロードを削除"
            disabled={downloadBusy}
            onPress={() => setConfirmDeleteOpen(true)}
          />
        ) : null}
      </GroupedSection>

      <GroupedSection header="情報">
        <ListRow title="ID" value={song.id} />
        <ListRow title="年度" value={song.yearLabel ?? "-"} />
        <ListRow title="作歌・作曲" subtitle={credits ?? "-"} subtitleLines={4} />
      </GroupedSection>

      <ActionSheet
        visible={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        testID="song-detail-delete-sheet"
        title="ダウンロードを削除しますか？"
        subtitle={`「${song.title}」の保存したファイルを端末から削除します。電波がない場所では使えなくなります。`}
        groups={[
          [
            {
              key: "delete",
              label: "削除する",
              icon: "delete",
              destructive: true,
              testID: "song-detail-delete-confirm",
              onPress: () => runDownloadAction(() => downloadService.deleteSong(song.id), "削除できませんでした。"),
            },
          ],
        ]}
      />

      <SongActionSheet
        song={playlistSheetOpen ? song : null}
        onClose={() => setPlaylistSheetOpen(false)}
        onPlay={(target, source) => void playSong(target, source)}
        downloadState={downloadState}
        hideDetail
        initialMode="playlists"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  centered: {
    alignItems: "center",
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 48,
  },
  error: {
    ...type.body,
    textAlign: "center",
  },
  header: {
    alignItems: "center",
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 16,
  },
  artworkShadow: {
    borderRadius: 16,
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
  },
  title: {
    ...type.title2,
    marginTop: 20,
    textAlign: "center",
  },
  subline: {
    ...type.subheadline,
    marginTop: 4,
    textAlign: "center",
  },
  playRow: {
    flexDirection: "row",
    gap: 12,
    marginHorizontal: PAGE_INSET,
    marginTop: 20,
  },
  playButton: {
    alignItems: "center",
    borderRadius: 12,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    height: 50,
    justifyContent: "center",
  },
  playButtonLabel: {
    ...type.headline,
  },
  playButtonDisabled: {
    opacity: 0.4,
  },
  inlineError: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 10,
  },
});

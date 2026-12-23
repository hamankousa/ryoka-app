import * as ExpoRouter from "expo-router";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../fonts/Text";

import { hasAudioSource, hasScore, SongManifestItem } from "../../domain/manifest";
import { downloadService } from "../../features/download/downloadService";
import { playlistRepository } from "../../features/playlists/playlistRepository";
import { AudioSource } from "../../features/player/playerStore";
import { useAppSettings } from "../../features/settings/SettingsContext";
import type { SongDownloadState } from "../../features/songs/useSongLibraryState";
import { ActionSheet, SheetAction } from "../ios/ActionSheet";
import { Tappable } from "../ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../ios/typography";
import { useSingleFlight } from "../hooks/useSingleFlight";
import { slidesHref } from "../slides/openSlides";
import { SongArtwork } from "./SongArtwork";

type Props = {
  song: SongManifestItem | null;
  onClose: () => void;
  onPlay: (song: SongManifestItem, source: AudioSource) => void;
  downloadState?: SongDownloadState | null;
  /** Extra actions specific to the screen (e.g. remove from playlist). */
  extraActions?: SheetAction[];
  /** Hide "曲の詳細" when already on the detail page. */
  hideDetail?: boolean;
  /** Open straight on the playlist picker (e.g. from a "プレイリストに追加" row). */
  initialMode?: "actions" | "playlists";
  /** Called before moving to another screen (e.g. to close the Now Playing sheet first). */
  onNavigate?: () => void;
};

function navigate(href: string) {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  router?.push(href as never);
}

/** Every secondary action for a song, in one sheet (play as piano, lyrics, score, playlist, download). */
export function SongActionSheet({
  song,
  onClose,
  onPlay,
  downloadState,
  extraActions,
  hideDetail = false,
  initialMode = "actions",
  onNavigate,
}: Props) {
  const go = (href: string) => {
    onNavigate?.();
    navigate(href);
  };
  const { palette } = useAppSettings();
  const [mode, setMode] = useState<"actions" | "playlists" | "confirmDelete">("actions");
  const [playlists, setPlaylists] = useState<Array<{ id: string; name: string; count: number }>>([]);
  const [addedTo, setAddedTo] = useState<Record<string, boolean>>({});
  const [newName, setNewName] = useState("");
  // a quick double tap must not add the song (or make the playlist) twice
  const saving = useSingleFlight();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (song && initialMode === "playlists") {
      setMode("playlists");
      void loadPlaylists();
    }
    if (!song) {
      setMode("actions");
      setAddedTo({});
      setNewName("");
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song]);

  const loadPlaylists = async () => {
    try {
      const list = await playlistRepository.listPlaylists();
      setPlaylists(list.map((item) => ({ id: item.id, name: item.name, count: item.items?.length ?? 0 })));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "プレイリストの読み込みに失敗しました。");
    }
  };

  const addTo = (playlistId: string) => saving.run(async () => {
    if (!song) {
      return;
    }
    try {
      await playlistRepository.addSongToPlaylist(playlistId, song.id);
      setAddedTo((current) => ({ ...current, [playlistId]: true }));
      setError(null);
      await loadPlaylists();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "追加に失敗しました。");
    }
  });

  const createAndAdd = () => saving.run(async () => {
    if (!song) {
      return;
    }
    try {
      const name = newName.trim().length > 0 ? newName.trim() : "新しいプレイリスト";
      const playlist = await playlistRepository.createPlaylist(name);
      await playlistRepository.addSongToPlaylist(playlist.id, song.id);
      setAddedTo((current) => ({ ...current, [playlist.id]: true }));
      setNewName("");
      setError(null);
      await loadPlaylists();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "作成に失敗しました。");
    }
  });

  if (!song) {
    return <ActionSheet visible={false} onClose={onClose} />;
  }

  const downloadActions: SheetAction[] = [];
  if (Platform.OS !== "web" && downloadState) {
    if (downloadState.canDownload) {
      downloadActions.push({
        key: "download",
        label: downloadState.badge === "更新あり" ? "最新版をダウンロード" : "ダウンロード",
        icon: "download",
        testID: "song-action-download",
        onPress: () => void downloadService.downloadSong(song),
      });
    }
    if (downloadState.canRetry) {
      downloadActions.push({
        key: "retry",
        label: "ダウンロードを再試行",
        detail: downloadState.badge,
        icon: "refresh",
        testID: "song-action-retry",
        onPress: () => void downloadService.retrySongDownload(song),
      });
    }
    if (downloadState.canCancel) {
      downloadActions.push({
        key: "cancel",
        label: "ダウンロードを中止",
        detail: downloadState.badge.replace("ダウンロード中 ", ""),
        icon: "cancel",
        testID: "song-action-cancel-download",
        onPress: () => downloadService.cancelSongDownload(song.id),
      });
    }
    if (downloadState.canDelete) {
      downloadActions.push({
        key: "delete",
        label: "ダウンロードを削除",
        icon: "delete",
        destructive: true,
        keepOpen: true,
        testID: "song-action-delete-download",
        onPress: () => setMode("confirmDelete"),
      });
    }
  }

  const actionGroups: SheetAction[][] = [
    [
      // A part the song does not have stays in the list, greyed out with "ありません".
      {
        key: "vocal",
        label: "歌で再生",
        icon: "sourceVocal",
        testID: "song-action-play-vocal",
        onPress: () => onPlay(song, "vocal"),
        ...(hasAudioSource(song, "vocal") ? {} : { disabled: true, detail: "ありません" }),
      },
      {
        key: "piano",
        label: "ピアノで再生",
        icon: "sourcePiano",
        testID: "song-action-play-piano",
        onPress: () => onPlay(song, "piano"),
        ...(hasAudioSource(song, "piano") ? {} : { disabled: true, detail: "ありません" }),
      },
      // 耳コピ (the melody a program wrote down from the vocal) only shows for songs that have it.
      ...(hasAudioSource(song, "transcribed")
        ? [
            {
              key: "transcribed",
              label: "耳コピで再生",
              icon: "musicNote" as const,
              testID: "song-action-play-transcribed",
              detail: "歌から自動",
              onPress: () => onPlay(song, "transcribed"),
            },
          ]
        : []),
    ],
    [
      { key: "lyrics", label: "歌詞を見る", icon: "lyrics", testID: "song-action-lyrics", onPress: () => go(`/lyrics/${song.id}`) },
      {
        key: "score",
        label: "楽譜を見る",
        icon: "score",
        testID: "song-action-score",
        onPress: () => go(`/score/${song.id}`),
        ...(hasScore(song) ? {} : { disabled: true, detail: "ありません" }),
      },
      // Big-screen lyrics (projector / TV) need the browser's fullscreen and vertical writing.
      ...(Platform.OS === "web"
        ? [
            {
              key: "slides",
              label: "スライドで映す",
              icon: "slides" as const,
              testID: "song-action-slides",
              onPress: () => go(slidesHref([song.id])),
            },
          ]
        : []),
      ...(hideDetail
        ? []
        : [{ key: "detail", label: "曲の詳細", icon: "info" as const, testID: "song-action-detail", onPress: () => go(`/song/${song.id}`) }]),
    ],
    [
      {
        key: "playlist",
        label: "プレイリストに追加…",
        icon: "addToList",
        keepOpen: true,
        testID: `playlist-add-open-${song.id}`,
        onPress: () => {
          setMode("playlists");
          void loadPlaylists();
        },
      },
      ...(extraActions ?? []),
    ],
    ...(downloadActions.length > 0 ? [downloadActions] : []),
  ];

  const playlistGroups: SheetAction[][] =
    playlists.length > 0
      ? [
          playlists.map((playlist) => ({
            key: playlist.id,
            label: playlist.name,
            detail: addedTo[playlist.id] ? "追加しました" : `${playlist.count}曲`,
            icon: addedTo[playlist.id] ? ("checkCircle" as const) : ("playlist" as const),
            keepOpen: true,
            testID: `playlist-add-target-${playlist.id}`,
            onPress: () => void addTo(playlist.id),
          })),
        ]
      : [];

  const confirmDeleteGroups: SheetAction[][] = [
    [
      {
        key: "confirm-delete",
        label: "削除する",
        icon: "delete",
        destructive: true,
        testID: "song-action-delete-download-confirm",
        onPress: () => void downloadService.deleteSong(song.id),
      },
    ],
  ];

  const sheetTitle =
    mode === "playlists" ? "プレイリストに追加" : mode === "confirmDelete" ? "ダウンロードを削除しますか？" : song.title;
  const sheetSubtitle =
    mode === "playlists"
      ? song.title
      : mode === "confirmDelete"
        ? `「${song.title}」の保存したファイルを端末から消します。ネットにつながっていれば、これまでどおり再生できます。`
        : [song.yearLabel, song.credits?.join(" / ")].filter(Boolean).join("\n");

  return (
    <ActionSheet
      visible
      onClose={onClose}
      testID="song-action-sheet"
      title={sheetTitle}
      subtitle={sheetSubtitle}
      headerAccessory={<SongArtwork songId={song.id} size={52} />}
      groups={mode === "playlists" ? playlistGroups : mode === "confirmDelete" ? confirmDeleteGroups : actionGroups}
      cancelLabel={mode === "playlists" ? "完了" : "キャンセル"}
    >
      {mode === "playlists" ? (
        <View style={[styles.newCard, { backgroundColor: palette.surfaceBackground }]}>
          {playlists.length === 0 ? (
            <Text style={[styles.hint, { color: palette.textSecondary }]}>
              まだプレイリストがありません。名前を付けて作成できます。
            </Text>
          ) : null}
          <TextInput
            testID="playlist-add-new-name-input"
            value={newName}
            onChangeText={setNewName}
            placeholder="新しいプレイリストの名前"
            placeholderTextColor={palette.textTertiary}
            returnKeyType="done"
            onSubmitEditing={() => void createAndAdd()}
            style={[styles.input, { color: palette.textPrimary, borderBottomColor: palette.separator }]}
          />
          <Tappable testID="playlist-add-create" style={styles.createButton} onPress={() => void createAndAdd()}>
            <Text style={[styles.createLabel, { color: palette.accent }]}>作成して追加</Text>
          </Tappable>
          {error ? <Text style={[styles.hint, { color: palette.danger }]}>{error}</Text> : null}
        </View>
      ) : null}
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  newCard: {
    borderRadius: 16,
    paddingHorizontal: PAGE_INSET,
    paddingTop: 6,
  },
  hint: {
    ...type.footnote,
    paddingTop: 8,
  },
  input: {
    ...type.body,
    borderBottomWidth: StyleSheet.hairlineWidth,
    height: MIN_TOUCH + 4,
    outlineStyle: "none",
  } as never,
  createButton: {
    alignItems: "flex-start",
    justifyContent: "center",
    minHeight: MIN_TOUCH + 4,
  },
  createLabel: {
    ...type.body,
    fontWeight: "600",
  },
});

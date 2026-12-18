import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Share, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../../../src/ui/fonts/Text";

import { getAvailableAudioSources, SongManifestItem } from "../../../src/domain/manifest";
import { isSamePlaylistItem, Playlist, PlaylistItemRef } from "../../../src/domain/playlist";
import * as globalPlayerModule from "../../../src/features/player/globalPlayer";
import {
  getGlobalPlayerState,
  playSongWithQueue,
  toggleShuffleGlobal,
} from "../../../src/features/player/globalPlayer";
import { AudioSource } from "../../../src/features/player/playerStore";
import { playPlaylistFromIndex } from "../../../src/features/playlists/playlistPlayback";
import { playlistRepository } from "../../../src/features/playlists/playlistRepository";
import { encodePlaylistToYaml } from "../../../src/features/playlists/playlistShareCodec";
import { usePlaylistRefresh } from "../../../src/features/playlists/usePlaylistRefresh";
import { useAppSettings } from "../../../src/features/settings/SettingsContext";
import { loadSongs } from "../../../src/features/songs/loadSongs";
import { useSongLibraryState } from "../../../src/features/songs/useSongLibraryState";
import { useIsFocusedSafe } from "../../../src/ui/navigation/useIsFocusedSafe";
import { createManifestRepository } from "../../../src/infra/manifestRepository";
import { IconifyIcon } from "../../../src/ui/icons/IconifyIcon";
import { IconifyIconName } from "../../../src/ui/icons/iconifyXml";
import { ActionSheet, SheetAction } from "../../../src/ui/ios/ActionSheet";
import { GroupedSection } from "../../../src/ui/ios/GroupedSection";
import { ListRow } from "../../../src/ui/ios/ListRow";
import { HeaderButton, Screen } from "../../../src/ui/ios/Screen";
import { Tappable } from "../../../src/ui/ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../../../src/ui/ios/typography";
import { LoadingPulse } from "../../../src/ui/loading/LoadingPulse";
import { useSingleFlight } from "../../../src/ui/hooks/useSingleFlight";
import { openSlides } from "../../../src/ui/slides/openSlides";
import { SongActionSheet } from "../../../src/ui/songs/SongActionSheet";
import { songPlayTarget, usePlayChoice } from "../../../src/ui/songs/PlayChoice";
import { SONG_ROW_SEPARATOR_INSET, SongRow } from "../../../src/ui/songs/SongRow";

const manifestRepository = createManifestRepository({});

type NavigatorWithShare = Navigator & {
  share?: (data: { text?: string; title?: string }) => Promise<void>;
};

function canUseSystemShare() {
  if (Platform.OS !== "web") {
    return true;
  }
  return typeof (globalThis.navigator as NavigatorWithShare | undefined)?.share === "function";
}

export default function PlaylistDetailScreen() {
  const playChoice = usePlayChoice();
  const { palette } = useAppSettings();
  // hidden tabs stay mounted; they need not redraw for downloads until shown again
  const focused = useIsFocusedSafe();
  const library = useSongLibraryState({ active: focused });
  const params = useLocalSearchParams<{ playlistId?: string }>();
  const playlistId = typeof params.playlistId === "string" ? params.playlistId : "";
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [playlistLoaded, setPlaylistLoaded] = useState(false);
  const [songs, setSongs] = useState<SongManifestItem[]>([]);
  const [songsLoaded, setSongsLoaded] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [songsError, setSongsError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The song whose "…" menu is open, named by song and time added (never by position:
  // after a song is taken out, the same position holds the next song).
  const [menuRef, setMenuRef] = useState<PlaylistItemRef | null>(null);
  // a quick double tap must not take out, move, or rename twice
  const saving = useSingleFlight();
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const loadedNameRef = useRef<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [showShareText, setShowShareText] = useState(false);

  const songsById = useMemo(() => new Map(songs.map((song) => [song.id, song] as const)), [songs]);
  const playableSongs = useMemo(
    () =>
      (playlist?.items ?? [])
        .map((item) => songsById.get(item.songId) ?? null)
        .filter((song): song is SongManifestItem => Boolean(song)),
    [playlist, songsById],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The song list is read once; the playlist is read again whenever it may have changed.
  useEffect(() => {
    let mounted = true;
    loadSongs(manifestRepository)
      .then((manifest) => {
        if (mounted) {
          setSongs(manifest.songs);
        }
      })
      .catch((error) => {
        if (mounted) {
          setSongsError(error instanceof Error ? error.message : "曲の一覧の読み込みに失敗しました。");
        }
      })
      .finally(() => {
        if (mounted) {
          setSongsLoaded(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const reloadPlaylist = useCallback(async () => {
    const request = ++requestRef.current;
    const isStale = () => request !== requestRef.current || !mountedRef.current;
    try {
      const next = await playlistRepository.getPlaylist(playlistId);
      if (isStale()) {
        return;
      }
      setPlaylist(next);
      setPlaylistError(null);
      if (next) {
        // keep a name the person is typing; otherwise follow the stored name
        const previousName = loadedNameRef.current;
        setNameInput((current) => (previousName === null || current === previousName ? next.name : current));
        loadedNameRef.current = next.name;
      }
    } catch (error) {
      if (isStale()) {
        return;
      }
      setPlaylistError(error instanceof Error ? error.message : "プレイリストの読み込みに失敗しました。");
    } finally {
      if (!isStale()) {
        setPlaylistLoaded(true);
      }
    }
  }, [playlistId]);

  // another playlist opened in the same (kept) screen: start over
  useEffect(() => {
    setPlaylist(null);
    setPlaylistLoaded(false);
    setMenuRef(null);
    setMessage(null);
    setErrorMessage(null);
    loadedNameRef.current = null;
  }, [playlistId]);
  usePlaylistRefresh(() => void reloadPlaylist(), playlistId);

  const rename = () => saving.run(async () => {
    if (!playlist) {
      return;
    }
    try {
      const renamed = await playlistRepository.renamePlaylist(playlist.id, nameInput);
      loadedNameRef.current = renamed.name;
      setPlaylist(renamed);
      setNameInput(renamed.name);
      setMessage("名前を変えました。");
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "名前の変更に失敗しました。");
    }
  });

  const removeItem = (item: PlaylistItemRef) => saving.run(async () => {
    if (!playlist) {
      return;
    }
    try {
      const next = await playlistRepository.removeSong(playlist.id, item);
      setPlaylist(next);
      setMessage("プレイリストから外しました。");
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "削除に失敗しました。");
    }
  });

  const moveItem = (item: PlaylistItemRef, offset: -1 | 1) => saving.run(async () => {
    if (!playlist) {
      return;
    }
    try {
      const next = await playlistRepository.moveSong(playlist.id, item, offset);
      setPlaylist(next);
      setMessage("曲の順番を変えました。");
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "並び替えに失敗しました。");
    }
  });

  const setShuffle = (enabled: boolean) => {
    if (Boolean(getGlobalPlayerState()?.shuffleEnabled) !== enabled) {
      toggleShuffleGlobal();
    }
  };

  const playAt = async (index: number, source?: AudioSource) => {
    if (!playlist) {
      return;
    }
    try {
      await playPlaylistFromIndex(playlist, index, songs, source);
      setErrorMessage(null);
      setMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "再生に失敗しました。");
    }
  };

  // Start from a song this device can play: the player skips the others in the queue, but it
  // refuses to start on one (a song without any recording, or a piano-only song where the piano
  // does not play, such as on iPhone and in Expo Go).
  const canPlayHere = (globalPlayerModule as Partial<typeof globalPlayerModule>).canPlayOnThisDevice;
  const hasAnyAudio = (song: SongManifestItem | undefined) =>
    song !== undefined &&
    getAvailableAudioSources(song).length > 0 &&
    (canPlayHere ? canPlayHere(song) : true);

  const playAll = async (source: AudioSource) => {
    if (!playlist) {
      return;
    }
    const first = playlist.items.findIndex((item) => hasAnyAudio(songsById.get(item.songId)));
    if (first < 0) {
      setErrorMessage("再生できる曲がありません。");
      return;
    }
    setShuffle(false);
    await playAt(first, source);
  };

  const playShuffled = async (source: AudioSource) => {
    if (!playlist) {
      return;
    }
    const playable = playlist.items
      .map((item, index) => (hasAnyAudio(songsById.get(item.songId)) ? index : -1))
      .filter((index) => index >= 0);
    if (playable.length === 0) {
      setErrorMessage("再生できる曲がありません。");
      return;
    }
    setShuffle(true);
    await playAt(playable[Math.floor(Math.random() * playable.length)], source);
  };

  const playFromSheet = async (song: SongManifestItem, source: AudioSource) => {
    try {
      await playSongWithQueue(playableSongs, song, source, true);
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "再生に失敗しました。");
    }
  };

  const sharePlaylist = async () => {
    if (!playlist) {
      return;
    }
    const yamlText = encodePlaylistToYaml(playlist);
    try {
      if (Platform.OS === "web") {
        const navigatorWithShare = globalThis.navigator as NavigatorWithShare;
        if (typeof navigatorWithShare?.share === "function") {
          await navigatorWithShare.share({
            title: playlist.name,
            text: yamlText,
          });
          return;
        }
        setShowShareText(true);
        setShareOpen(true);
        return;
      }
      await Share.share({
        title: playlist.name,
        message: yamlText,
      });
    } catch {
      // The person closed the share sheet: nothing to do.
    }
  };

  const rowActions = (item: PlaylistItemRef, index: number): SheetAction[] => {
    const count = playlist?.items.length ?? 0;
    const target = { songId: item.songId, addedAt: item.addedAt };
    const actions: SheetAction[] = [];
    if (index > 0) {
      actions.push({
        key: "move-up",
        label: "1つ上へ移動",
        testID: `playlist-move-up-${index}`,
        onPress: () => void moveItem(target, -1),
      });
    }
    if (index < count - 1) {
      actions.push({
        key: "move-down",
        label: "1つ下へ移動",
        testID: `playlist-move-down-${index}`,
        onPress: () => void moveItem(target, 1),
      });
    }
    actions.push({
      key: "remove",
      label: "このプレイリストから外す",
      icon: "delete",
      destructive: true,
      testID: `playlist-remove-row-${index}`,
      onPress: () => void removeItem(target),
    });
    return actions;
  };

  const isLoading = !playlistLoaded || !songsLoaded;
  const loadError = playlistError ?? songsError;
  if (isLoading || !playlist) {
    return (
      <Screen title="プレイリスト" showBack>
        {isLoading ? (
          <LoadingPulse
            label="プレイリストを読み込み中..."
            accentColor={palette.accent}
            textColor={palette.textPrimary}
            hintColor={palette.textSecondary}
          />
        ) : (
          <Text style={[styles.message, { color: palette.danger }]}>
            {loadError ?? "プレイリストが見つかりません。"}
          </Text>
        )}
      </Screen>
    );
  }

  const menuIndex = menuRef ? playlist.items.findIndex((item) => isSamePlaylistItem(item, menuRef)) : -1;
  const menuItem = menuIndex >= 0 ? playlist.items[menuIndex] : null;
  const menuSong = menuItem ? (songsById.get(menuItem.songId) ?? null) : null;
  const shareText = showShareText ? encodePlaylistToYaml(playlist) : null;
  const systemShare = canUseSystemShare();
  const hasPlayable = playableSongs.length > 0;
  const nameChanged = nameInput.trim().length > 0 && nameInput.trim() !== playlist.name;

  return (
    <Screen
      title={playlist.name}
      subtitle={`${playlist.items.length}曲`}
      showBack
      headerRight={
        <View style={styles.headerButtons}>
          {Platform.OS === "web" && hasPlayable ? (
            <HeaderButton
              testID="playlist-open-slides"
              icon="slides"
              accessibilityLabel="このプレイリストの歌詞をスライドで映す"
              onPress={() => {
                openSlides(playlist.items.map((item) => item.songId).filter((id) => songsById.has(id)));
              }}
            />
          ) : null}
        <HeaderButton
          testID="playlist-share-open"
          icon="share"
          accessibilityLabel="このプレイリストを共有"
          onPress={() => {
            setShowShareText(!systemShare);
            setShareOpen(true);
          }}
        />
        </View>
      }
    >
      <View style={styles.playButtons}>
        <PlayButton
          testID="playlist-play-start"
          icon="play"
          label="再生"
          disabled={!hasPlayable}
          onPress={() =>
            playChoice.ask(
              {
                title: playlist?.name ?? "プレイリスト",
                subtitle: "最初から再生します。どちらで聴きますか？",
              },
              (source) => void playAll(source),
            )
          }
        />
        <PlayButton
          testID="playlist-shuffle-start"
          icon="shuffle"
          label="シャッフル"
          disabled={!hasPlayable}
          onPress={() =>
            playChoice.ask(
              {
                title: playlist?.name ?? "プレイリスト",
                subtitle: "シャッフルで再生します。どちらで聴きますか？",
              },
              (source) => void playShuffled(source),
            )
          }
        />
      </View>

      {errorMessage ?? loadError ? (
        <Text style={[styles.message, { color: palette.danger }]} accessibilityLiveRegion="polite">
          {errorMessage ?? loadError}
        </Text>
      ) : null}
      {message && !errorMessage && !loadError ? (
        <Text style={[styles.message, { color: palette.textSecondary }]} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}

      {playlist.items.length > 0 ? (
        <GroupedSection
          header="曲"
          footer="曲を押すとそこから再生します。順番の入れ替えや削除は「…」から。"
          separatorInset={SONG_ROW_SEPARATOR_INSET}
        >
          {playlist.items.map((item, index) => {
            const song = songsById.get(item.songId) ?? null;
            const key = `${item.songId}:${item.addedAt}:${index}`;
            if (!song) {
              return (
                <ListRow
                  key={key}
                  title={`不明曲: ${item.songId}`}
                  subtitle={`${index + 1}曲目 · この曲は見つかりません`}
                  accessory={
                    <Tappable
                      testID={`playlist-row-more-${index}`}
                      accessibilityLabel={`${index + 1}曲目のその他の操作`}
                      style={styles.moreButton}
                      onPress={() => setMenuRef({ songId: item.songId, addedAt: item.addedAt })}
                    >
                      <IconifyIcon name="more" size={22} color={palette.textSecondary} />
                    </Tappable>
                  }
                />
              );
            }
            return (
              <SongRow
                key={key}
                testID={`playlist-play-row-${index}`}
                song={song}
                subtitle={[`${index + 1}曲目`, song.yearLabel].filter(Boolean).join(" · ")}
                isCurrent={library.currentSongId === song.id}
                isPlaying={library.isPlaying}
                downloadMark={library.getDownloadMark(song)}
                onPress={() =>
                  playChoice.ask(songPlayTarget(song), (source) => void playAt(index, source))
                }
                onMore={() => setMenuRef({ songId: item.songId, addedAt: item.addedAt })}
              />
            );
          })}
        </GroupedSection>
      ) : (
        <View style={styles.empty}>
          <IconifyIcon name="musicNote" size={40} color={palette.textTertiary} />
          <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>まだ曲が入っていません</Text>
          <Text style={[styles.emptyBody, { color: palette.textSecondary }]}>
            「一覧」や「検索」で曲の右にある「…」を押し、「プレイリストに追加」を選んでください。
          </Text>
        </View>
      )}

      <GroupedSection header="名前を変更">
        <View style={styles.inputRow}>
          <TextInput
            testID="playlist-rename-input"
            value={nameInput}
            onChangeText={setNameInput}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (nameChanged) {
                void rename();
              }
            }}
            placeholder="プレイリストの名前"
            placeholderTextColor={palette.textTertiary}
            accessibilityLabel="プレイリストの名前"
            style={[styles.input, { color: palette.textPrimary }]}
          />
        </View>
        <ListRow
          testID="playlist-rename-submit"
          title="名前を保存"
          tinted
          disabled={!nameChanged || saving.busy}
          onPress={() => void rename()}
        />
      </GroupedSection>

      {/* "…" for a song in the manifest: every song action + playlist-specific ones. */}
      {playChoice.sheet}
      <SongActionSheet
        song={menuSong}
        onClose={() => setMenuRef(null)}
        onPlay={(song, source) => void playFromSheet(song, source)}
        downloadState={menuSong ? library.getDownloadState(menuSong) : null}
        extraActions={menuItem && menuSong ? rowActions(menuItem, menuIndex) : undefined}
      />

      {/* "…" for a song that is no longer in the song list. */}
      <ActionSheet
        visible={menuItem !== null && !menuSong}
        onClose={() => setMenuRef(null)}
        testID="playlist-row-sheet"
        title={menuItem ? `不明曲: ${menuItem.songId}` : undefined}
        subtitle="曲の一覧に見つからないため再生できません。"
        groups={menuItem ? [rowActions(menuItem, menuIndex)] : []}
      />

      <ActionSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        testID="playlist-share-sheet"
        title="プレイリストを共有"
        subtitle="受け取った人は「プレイリスト」画面の「取り込む」に貼り付けると、同じプレイリストを作れます。"
        groups={[
          [
            ...(systemShare
              ? [
                  {
                    key: "share",
                    label: "ほかのアプリで送る",
                    icon: "share" as const,
                    testID: "playlist-share-submit",
                    onPress: () => void sharePlaylist(),
                  },
                ]
              : []),
            {
              key: "text",
              label: showShareText ? "共有用の文字を隠す" : "共有用の文字を表示",
              keepOpen: true,
              testID: "playlist-share-show-text",
              onPress: () => setShowShareText((value) => !value),
            },
          ],
        ]}
      >
        {shareText ? (
          <View style={[styles.shareCard, { backgroundColor: palette.surfaceBackground }]}>
            <Text style={[styles.shareHint, { color: palette.textSecondary }]}>長押しで選んでコピーできます。</Text>
            <Text selectable testID="playlist-share-text" style={[styles.shareText, { color: palette.textPrimary }]}>
              {shareText}
            </Text>
          </View>
        ) : null}
      </ActionSheet>
    </Screen>
  );
}

type PlayButtonProps = {
  testID: string;
  icon: IconifyIconName;
  label: string;
  disabled?: boolean;
  onPress: () => void;
};

/** Wide 50pt button under the title (Apple Music's "再生" / "シャッフル"). */
function PlayButton({ testID, icon, label, disabled = false, onPress }: PlayButtonProps) {
  const { palette } = useAppSettings();
  return (
    <Tappable
      testID={testID}
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      feedback="highlight"
      highlightColor={palette.pressedBackground}
      style={[styles.playButton, { backgroundColor: palette.surfaceBackground }, disabled && styles.disabled]}
      onPress={onPress}
    >
      <IconifyIcon name={icon} size={20} color={palette.accent} />
      <Text style={[styles.playButtonLabel, { color: palette.accent }]}>{label}</Text>
    </Tappable>
  );
}

const styles = StyleSheet.create({
  headerButtons: {
    flexDirection: "row",
  },
  playButtons: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
    paddingHorizontal: PAGE_INSET,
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
  disabled: {
    opacity: 0.4,
  },
  message: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 12,
  },
  moreButton: {
    alignItems: "center",
    justifyContent: "center",
    marginRight: -PAGE_INSET,
    minHeight: MIN_TOUCH,
    width: MIN_TOUCH + 8,
  },
  inputRow: {
    justifyContent: "center",
    minHeight: MIN_TOUCH + 6,
    paddingHorizontal: PAGE_INSET,
  },
  input: {
    ...type.body,
    minHeight: MIN_TOUCH + 6,
    outlineStyle: "none",
  } as never,
  empty: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: PAGE_INSET * 2,
    paddingVertical: 32,
  },
  emptyTitle: {
    ...type.headline,
    textAlign: "center",
  },
  emptyBody: {
    ...type.subheadline,
    textAlign: "center",
  },
  shareCard: {
    borderRadius: 16,
    gap: 6,
    padding: PAGE_INSET,
  },
  shareHint: {
    ...type.footnote,
  },
  shareText: {
    ...type.footnote,
    fontFamily: Platform.select({
      ios: "Menlo",
      android: "monospace",
      default: "ui-monospace, monospace",
    }),
  },
});

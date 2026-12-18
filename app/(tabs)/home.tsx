import * as ExpoRouter from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { SongManifestItem } from "../../src/domain/manifest";
import * as globalPlayer from "../../src/features/player/globalPlayer";
import { AudioSource } from "../../src/features/player/playerStore";
import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { pickSongOfTheDay } from "../../src/features/songs/dailyPick";
import { loadSongs } from "../../src/features/songs/loadSongs";
import { useSongLibraryState } from "../../src/features/songs/useSongLibraryState";
import { useIsFocusedSafe } from "../../src/ui/navigation/useIsFocusedSafe";
import { useStableHandlers } from "../../src/ui/hooks/useStableHandlers";
import { getEraKey, getEraLabel } from "../../src/features/songs/yearFilters";
import { createManifestRepository } from "../../src/infra/manifestRepository";
import { Text } from "../../src/ui/fonts/Text";
import { IconifyIcon } from "../../src/ui/icons/IconifyIcon";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { ICON_ROW_SEPARATOR_INSET, ListRow } from "../../src/ui/ios/ListRow";
import { Screen } from "../../src/ui/ios/Screen";
import { Tappable } from "../../src/ui/ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../../src/ui/ios/typography";
import { ERA_COLORS, SongArtwork } from "../../src/ui/songs/SongArtwork";
import { SongActionSheet } from "../../src/ui/songs/SongActionSheet";
import { usePlayChoice } from "../../src/ui/songs/PlayChoice";
import { SongCard } from "../../src/ui/songs/SongCard";
import { SHELF_GAP, Shelf } from "../../src/ui/ios/Shelf";
import { useRecentlyPlayed } from "../../src/features/history/useRecentlyPlayed";
import { buildEraShelves, resolveSongIds } from "../../src/features/songs/shelves";

const manifestRepository = createManifestRepository({});
const CARD_SIZE = 148;

const isTestEnv = (() => {
  const withProcess = globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> };
  };
  return withProcess.process?.env?.NODE_ENV === "test";
})();

function navigate(href: string) {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  router?.push(href as never);
}

export default function HomeTabScreen() {
  const { palette } = useAppSettings();
  // hidden tabs stay mounted; they need not redraw for downloads until shown again
  const focused = useIsFocusedSafe();
  const library = useSongLibraryState({ active: focused });
  const playChoice = usePlayChoice();
  // song cards are memoized: give them the same handlers on every render
  const stable = useStableHandlers();
  const [songs, setSongs] = useState<SongManifestItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menuSong, setMenuSong] = useState<SongManifestItem | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  useEffect(() => {
    if (isTestEnv) {
      return;
    }
    let mounted = true;
    loadSongs(manifestRepository)
      .then((result) => {
        if (mounted) {
          setSongs(result.songs);
        }
      })
      .catch((error) => {
        if (mounted) {
          setLoadError(error instanceof Error ? error.message : "曲の読み込みに失敗しました。");
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const songOfTheDay = useMemo(() => pickSongOfTheDay(songs, new Date()), [songs]);
  const recentIds = useRecentlyPlayed(!isTestEnv);
  const recentlyPlayed = useMemo(() => resolveSongIds(recentIds, songs).slice(0, 15), [recentIds, songs]);
  const eraShelves = useMemo(() => buildEraShelves(songs), [songs]);

  const renderCards = (items: SongManifestItem[], prefix: string) =>
    items.map((song) => (
      <SongCard
        key={song.id}
        testID={`${prefix}-${song.id}`}
        song={song}
        size={CARD_SIZE}
        isCurrent={library.currentSongId === song.id}
        isPlaying={library.currentSongId === song.id && library.isPlaying}
        onPress={stable(`${prefix}-play-${song.id}`, () =>
          playChoice.ask({ title: song.title, songId: song.id }, (source) => void play(song, source, items))
        )}
        onMore={stable(`${prefix}-more-${song.id}`, () => setMenuSong(song))}
      />
    ));

  const play = useCallback(
    async (song: SongManifestItem, source: AudioSource = "vocal", queue: SongManifestItem[] = songs) => {
      try {
        await globalPlayer.playSongWithQueue(queue.length > 0 ? queue : [song], song, source, true);
        setPlaybackError(null);
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : "再生に失敗しました。");
      }
    },
    [songs],
  );

  return (
    <Screen title="恵迪寮 寮歌" subtitle={songs.length > 0 ? `${songs.length}曲を収録` : undefined}>
      {songOfTheDay ? (
        <View style={styles.sectionWrap}>
          <Text accessibilityRole="header" style={[styles.sectionHeader, { color: palette.textSecondary }]}>
            今日の一曲
          </Text>
          <View style={[styles.featured, { backgroundColor: ERA_COLORS[getEraKey(songOfTheDay.id)] }]}>
            <View style={styles.featuredArt}>
              <SongArtwork songId={songOfTheDay.id} size={96} />
            </View>
            <View style={styles.featuredTexts}>
              <Text style={styles.featuredEra}>{getEraLabel(getEraKey(songOfTheDay.id))}</Text>
              <Text style={styles.featuredTitle} numberOfLines={2}>
                {songOfTheDay.title}
              </Text>
              <Text style={styles.featuredSub} numberOfLines={1}>
                {songOfTheDay.yearLabel ?? ""}
              </Text>
              <View style={styles.featuredActions}>
                <Tappable
                  testID="home-song-of-the-day"
                  accessibilityLabel={`今日の一曲「${songOfTheDay.title}」を再生`}
                  feedback="scale"
                  style={styles.featuredLyricsTouch}
                  onPress={() =>
                    playChoice.ask(
                      { title: songOfTheDay.title, songId: songOfTheDay.id },
                      (source) => void play(songOfTheDay, source),
                    )
                  }
                >
                  <View style={styles.featuredPlay}>
                    <IconifyIcon name="play" size={16} color="#000000" />
                    <Text style={styles.featuredPlayLabel}>再生</Text>
                  </View>
                </Tappable>
                <Tappable
                  testID="home-song-of-the-day-lyrics"
                  accessibilityLabel={`${songOfTheDay.title}の歌詞を見る`}
                  feedback="scale"
                  style={styles.featuredLyricsTouch}
                  onPress={() => navigate(`/lyrics/${songOfTheDay.id}`)}
                >
                  <View style={styles.featuredLyrics}>
                    <IconifyIcon name="lyrics" size={16} color="#FFFFFF" />
                    <Text style={styles.featuredLyricsLabel}>歌詞</Text>
                  </View>
                </Tappable>
              </View>
            </View>
          </View>
        </View>
      ) : null}

      {loadError ? <Text style={[styles.message, { color: palette.danger }]}>{loadError}</Text> : null}
      {playbackError ? (
        <Text style={[styles.message, { color: palette.danger }]}>再生できませんでした: {playbackError}</Text>
      ) : null}

      {recentlyPlayed.length > 0 ? (
        <Shelf title="最近再生した曲" testID="home-shelf-recent" snapInterval={CARD_SIZE + SHELF_GAP}>
          {renderCards(recentlyPlayed, "home-recent")}
        </Shelf>
      ) : null}

      {eraShelves.map((shelf) => (
        <Shelf
          key={shelf.era}
          title={shelf.title}
          subtitle={`${shelf.songs.length}曲`}
          testID={`home-shelf-era-${shelf.era}`}
          seeAllTestID={`home-shelf-era-${shelf.era}-all`}
          onSeeAll={() => navigate(`/list?era=${shelf.era}`)}
          snapInterval={CARD_SIZE + SHELF_GAP}
        >
          {renderCards(shelf.songs, `home-era-${shelf.era}`)}
        </Shelf>
      ))}

      <GroupedSection header="その他" separatorInset={ICON_ROW_SEPARATOR_INSET}>
        <ListRow
          title="曲を検索"
          subtitle="曲名・作歌者・作曲者・年度で探す"
          icon="tabSearch"
          iconBackground="#007AFF"
          accessory="chevron"
          testID="home-link-search"
          onPress={() => navigate("/search")}
        />
        <ListRow
          title="曲一覧"
          subtitle="元号ごとにすべての寮歌"
          icon="tabList"
          iconBackground="#5856D6"
          accessory="chevron"
          testID="home-link-list"
          onPress={() => navigate("/list")}
        />
        <ListRow
          title="プレイリスト"
          subtitle="自分で並べた曲を続けて再生"
          icon="playlist"
          iconBackground="#FF2D55"
          accessory="chevron"
          testID="home-link-playlists"
          onPress={() => navigate("/playlists")}
        />
        <ListRow
          title="設定"
          subtitle="表示・文字・再生"
          icon="settings"
          iconBackground="#8E8E93"
          accessory="chevron"
          testID="home-link-settings"
          onPress={() => navigate("/settings")}
        />
      </GroupedSection>

      {playChoice.sheet}
      <SongActionSheet
        song={menuSong}
        onClose={() => setMenuSong(null)}
        onPlay={(song, source) => void play(song, source)}
        downloadState={menuSong ? library.getDownloadState(menuSong) : null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionWrap: {
    marginHorizontal: PAGE_INSET,
    marginTop: 22,
  },
  sectionHeader: {
    ...type.footnote,
    paddingBottom: 7,
    paddingHorizontal: PAGE_INSET,
  },
  featured: {
    alignItems: "center",
    borderRadius: 22,
    flexDirection: "row",
    gap: 16,
    padding: 16,
  },
  featuredArt: {
    borderColor: "rgba(255,255,255,0.45)",
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: "hidden",
  },
  featuredTexts: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  featuredEra: {
    ...type.footnote,
    color: "rgba(255,255,255,0.85)",
    fontWeight: "600",
  },
  featuredTitle: {
    ...type.title2,
    color: "#FFFFFF",
  },
  featuredSub: {
    ...type.subheadline,
    color: "rgba(255,255,255,0.9)",
  },
  featuredActions: {
    alignItems: "center",
    columnGap: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 8,
  },
  featuredLyricsTouch: {
    justifyContent: "center",
    minHeight: MIN_TOUCH,
  },
  featuredLyrics: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.22)",
    borderRadius: 18,
    flexDirection: "row",
    gap: 4,
    height: 36,
    paddingHorizontal: 14,
  },
  featuredLyricsLabel: {
    ...type.subheadline,
    color: "#FFFFFF",
    fontWeight: "700",
  },
  featuredPlay: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    flexDirection: "row",
    gap: 4,
    height: 36,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  featuredPlayLabel: {
    ...type.subheadline,
    color: "#000000",
    fontWeight: "700",
  },
  message: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 12,
  },
});

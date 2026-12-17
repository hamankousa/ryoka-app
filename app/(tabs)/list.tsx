import * as ExpoRouter from "expo-router";
import { ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../../src/ui/fonts/Text";

import { SongManifestItem } from "../../src/domain/manifest";
import { playSongWithQueue } from "../../src/features/player/globalPlayer";
import { AudioSource } from "../../src/features/player/playerStore";
import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { loadSongs } from "../../src/features/songs/loadSongs";
import { useSongLibraryState } from "../../src/features/songs/useSongLibraryState";
import { useIsFocusedSafe } from "../../src/ui/navigation/useIsFocusedSafe";
import { useStableHandlers } from "../../src/ui/hooks/useStableHandlers";
import { ERA_ORDER, EraKey, getEraKey, getEraLabel } from "../../src/features/songs/yearFilters";
import { createManifestRepository } from "../../src/infra/manifestRepository";
import { Chip } from "../../src/ui/ios/Chip";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { Screen } from "../../src/ui/ios/Screen";
import { PAGE_INSET, type } from "../../src/ui/ios/typography";
import { LoadingPulse } from "../../src/ui/loading/LoadingPulse";
import { BulkDownloadMenu } from "../../src/ui/songs/BulkDownloadMenu";
import { SongActionSheet } from "../../src/ui/songs/SongActionSheet";
import { usePlayChoice } from "../../src/ui/songs/PlayChoice";
import { SONG_ROW_SEPARATOR_INSET, SongRow } from "../../src/ui/songs/SongRow";

const manifestRepository = createManifestRepository({});

/** `?era=m` from a home shelf's "すべて表示" (read lazily so tests can mock expo-router freely). */
function useRequestedEra(): EraKey | null {
  const useParams = (
    ExpoRouter as {
      useLocalSearchParams?: () => Record<string, string | string[] | undefined>;
    }
  ).useLocalSearchParams;
  const params = typeof useParams === "function" ? useParams() : {};
  const era = typeof params?.era === "string" ? params.era : null;
  return era && (ERA_ORDER as readonly string[]).includes(era) ? (era as EraKey) : null;
}

export default function ListTabScreen() {
  const { palette } = useAppSettings();
  // hidden tabs stay mounted; they need not redraw for downloads until shown again
  const focused = useIsFocusedSafe();
  const library = useSongLibraryState({ active: focused });
  const stable = useStableHandlers();
  const playChoice = usePlayChoice();
  const [songs, setSongs] = useState<SongManifestItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [menuSong, setMenuSong] = useState<SongManifestItem | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionOffsets = useRef<Partial<Record<EraKey, number>>>({});
  const requestedEra = useRequestedEra();
  const jumpedEra = useRef<EraKey | null>(null);

  // The tab may already be open: jump when a different era is requested later.
  useEffect(() => {
    const y = requestedEra ? sectionOffsets.current[requestedEra] : undefined;
    if (requestedEra && y !== undefined) {
      jumpedEra.current = requestedEra;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 100), animated: true });
    }
  }, [requestedEra]);

  useEffect(() => {
    let mounted = true;
    async function run() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const result = await loadSongs(manifestRepository);
        if (mounted) {
          setSongs(result.songs);
        }
      } catch (error) {
        if (mounted) {
          setErrorMessage(error instanceof Error ? error.message : "一覧データの読み込みに失敗しました。");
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

  const playSong = useCallback(
    async (song: SongManifestItem, source: AudioSource) => {
      try {
        await playSongWithQueue(songs, song, source, true);
        setPlaybackError(null);
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : "再生に失敗しました。");
      }
    },
    [songs],
  );

  const groupedSongs = useMemo(() => {
    const groups = new Map<EraKey, SongManifestItem[]>();
    for (const song of songs) {
      const key = getEraKey(song.id);
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)?.push(song);
    }
    return ERA_ORDER.map((key) => ({
      key,
      label: getEraLabel(key),
      songs: groups.get(key) ?? [],
    })).filter((section) => section.songs.length > 0);
  }, [songs]);

  return (
    <Screen
      title="曲一覧"
      subtitle={songs.length > 0 ? `全${songs.length}曲 · 曲を押すと再生します` : undefined}
      scrollRef={scrollRef}
      headerRight={
        <BulkDownloadMenu
          testIDPrefix="list"
          songs={songs}
          scopeLabel={`全${songs.length}曲`}
          downloadSnapshot={library.downloadSnapshot}
        />
      }
    >
      {groupedSongs.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.jumpRow}
          accessibilityLabel="元号へ移動"
        >
          {groupedSongs.map((section) => (
            <Chip
              key={section.key}
              label={section.label}
              testID={`list-jump-${section.key}`}
              accessibilityLabel={`${section.label}へ移動`}
              onPress={() => {
                const y = sectionOffsets.current[section.key];
                if (typeof y === "number") {
                  scrollRef.current?.scrollTo({
                    y: Math.max(0, y - 100),
                    animated: true,
                  });
                }
              }}
            />
          ))}
        </ScrollView>
      ) : null}

      {isLoading ? (
        <LoadingPulse
          label="曲を読み込み中..."
          accentColor={palette.accent}
          textColor={palette.textPrimary}
          hintColor={palette.textSecondary}
        />
      ) : null}
      {errorMessage ? <Text style={[styles.error, { color: palette.danger }]}>{errorMessage}</Text> : null}
      {playbackError ? (
        <Text style={[styles.error, { color: palette.danger }]}>再生できませんでした: {playbackError}</Text>
      ) : null}

      {!isLoading && !errorMessage
        ? groupedSongs.map((section) => (
            <View
              key={section.key}
              onLayout={(event) => {
                const y = event.nativeEvent.layout.y;
                sectionOffsets.current[section.key] = y;
                if (requestedEra === section.key && jumpedEra.current !== section.key) {
                  jumpedEra.current = section.key;
                  scrollRef.current?.scrollTo({
                    y: Math.max(0, y - 100),
                    animated: false,
                  });
                }
              }}
            >
              <GroupedSection
                header={`${section.label}（${section.songs.length}曲）`}
                separatorInset={SONG_ROW_SEPARATOR_INSET}
              >
                {section.songs.map((song) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    isCurrent={library.currentSongId === song.id}
                    // only the current row shows playing; the others need not redraw on play/pause
                    isPlaying={library.currentSongId === song.id && library.isPlaying}
                    downloadMark={library.getDownloadMark(song)}
                    onPress={stable(`play-${song.id}`, () =>
                      playChoice.ask({ title: song.title, songId: song.id }, (source) => void playSong(song, source))
                    )}
                    onMore={stable(`more-${song.id}`, () => setMenuSong(song))}
                  />
                ))}
              </GroupedSection>
            </View>
          ))
        : null}

      {playChoice.sheet}
      <SongActionSheet
        song={menuSong}
        onClose={() => setMenuSong(null)}
        onPlay={(song, source) => void playSong(song, source)}
        downloadState={menuSong ? library.getDownloadState(menuSong) : null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  jumpRow: {
    gap: 8,
    paddingHorizontal: PAGE_INSET,
    paddingTop: 6,
  },
  error: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 12,
  },
});

import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../../src/ui/fonts/Text";

import { SongManifestItem } from "../../src/domain/manifest";
import { playSongWithQueue } from "../../src/features/player/globalPlayer";
import { AudioSource } from "../../src/features/player/playerStore";
import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { loadSongs } from "../../src/features/songs/loadSongs";
import {
  buildSongSearchView,
  EMPTY_SONG_SEARCH_FILTERS,
  formatDecadeLabel,
  formatYearLabel,
  hasActiveSongSearchFilters,
  SongSearchFilters,
} from "../../src/features/songs/songSearchView";
import { useSongLibraryState } from "../../src/features/songs/useSongLibraryState";
import { useIsFocusedSafe } from "../../src/ui/navigation/useIsFocusedSafe";
import { useStableHandlers } from "../../src/ui/hooks/useStableHandlers";
import { ERA_FILTERS, EraFilter, EraKey, getEraLabel } from "../../src/features/songs/yearFilters";
import { createManifestRepository } from "../../src/infra/manifestRepository";
import { Chip } from "../../src/ui/ios/Chip";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { Screen } from "../../src/ui/ios/Screen";
import { SearchField } from "../../src/ui/ios/SearchField";
import { Tappable } from "../../src/ui/ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../../src/ui/ios/typography";
import { LoadingPulse } from "../../src/ui/loading/LoadingPulse";
import { BulkDownloadMenu } from "../../src/ui/songs/BulkDownloadMenu";
import { SongActionSheet } from "../../src/ui/songs/SongActionSheet";
import { songPlayTarget, usePlayChoice } from "../../src/ui/songs/PlayChoice";
import { SONG_ROW_SEPARATOR_INSET, SongRow } from "../../src/ui/songs/SongRow";

const manifestRepository = createManifestRepository({});

/** One horizontally scrolling row of filter chips. Scrolls with the page (nothing is pinned). */
function ChipRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.chipRow}
      accessibilityLabel={label}
    >
      {children}
    </ScrollView>
  );
}

export default function SearchTabScreen() {
  const { palette } = useAppSettings();
  // hidden tabs stay mounted; they need not redraw for downloads until shown again
  const focused = useIsFocusedSafe();
  const library = useSongLibraryState({ active: focused });
  const stable = useStableHandlers();
  const playChoice = usePlayChoice();
  const [songs, setSongs] = useState<SongManifestItem[]>([]);
  const [filters, setFilters] = useState<SongSearchFilters>(EMPTY_SONG_SEARCH_FILTERS);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [menuSong, setMenuSong] = useState<SongManifestItem | null>(null);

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
          setErrorMessage(error instanceof Error ? error.message : "検索データの読み込みに失敗しました。");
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

  const view = useMemo(() => buildSongSearchView(songs, filters), [songs, filters]);
  const results = view.results;
  const active = view.filters;
  const hasFilters = hasActiveSongSearchFilters(active);

  const playSong = useCallback(
    async (song: SongManifestItem, source: AudioSource) => {
      try {
        // The queue is what the user sees: the current search results.
        await playSongWithQueue(results, song, source, true);
        setPlaybackError(null);
      } catch (error) {
        setPlaybackError(error instanceof Error ? error.message : "再生に失敗しました。");
      }
    },
    [results],
  );

  const setQuery = useCallback((query: string) => setFilters((current) => ({ ...current, query })), []);
  const selectEra = (era: EraFilter) => setFilters((current) => ({ ...current, era, decade: null, yearKey: null }));
  const selectDecade = (decade: number | null) => setFilters((current) => ({ ...current, decade, yearKey: null }));
  const selectYear = (yearKey: string | null) => setFilters((current) => ({ ...current, yearKey }));

  const showYearRows = active.era !== "all" && view.yearKeyOptions.length > 0;
  const showYearChips = showYearRows && (!view.requiresDecadeStep || active.decade !== null);
  const ready = !isLoading && !errorMessage;

  return (
    <Screen
      title="検索"
      headerRight={
        <BulkDownloadMenu
          testIDPrefix="search"
          songs={results}
          scopeLabel={hasFilters ? `表示中の${results.length}曲` : `全${results.length}曲`}
          downloadSnapshot={library.downloadSnapshot}
        />
      }
    >
      <View style={styles.searchWrap}>
        <SearchField
          testID="search-input"
          value={filters.query}
          onChangeText={setQuery}
          placeholder="曲名・人名・年度（かなでOK）"
        />
      </View>

      <ChipRow label="元号で絞り込む">
        {ERA_FILTERS.map((era) => (
          <Chip
            key={era}
            testID={`search-era-${era}`}
            label={era === "all" ? "すべて" : getEraLabel(era)}
            selected={active.era === era}
            onPress={() => selectEra(era)}
          />
        ))}
      </ChipRow>

      {showYearRows && view.requiresDecadeStep ? (
        <ChipRow label="年代で絞り込む">
          <Chip
            testID="search-decade-all"
            label="すべての年代"
            selected={active.decade === null}
            onPress={() => selectDecade(null)}
          />
          {view.decadeOptions.map((start) => (
            <Chip
              key={start}
              testID={`search-decade-${start}`}
              label={formatDecadeLabel(active.era as EraKey, start)}
              selected={active.decade === start}
              onPress={() => selectDecade(start)}
            />
          ))}
        </ChipRow>
      ) : null}

      {showYearChips ? (
        <ChipRow label="年度で絞り込む">
          <Chip
            testID="search-year-all"
            label="すべての年度"
            selected={active.yearKey === null}
            onPress={() => selectYear(null)}
          />
          {view.visibleYearKeyOptions.map((yearKey) => (
            <Chip
              key={yearKey}
              testID={`search-year-${yearKey}`}
              label={formatYearLabel(yearKey)}
              selected={active.yearKey === yearKey}
              onPress={() => selectYear(yearKey)}
            />
          ))}
        </ChipRow>
      ) : null}

      {isLoading ? (
        <LoadingPulse
          label="曲を読み込み中..."
          accentColor={palette.accent}
          textColor={palette.textPrimary}
          hintColor={palette.textSecondary}
        />
      ) : null}
      {errorMessage ? <Text style={[styles.message, { color: palette.danger }]}>{errorMessage}</Text> : null}
      {playbackError ? (
        <Text style={[styles.message, { color: palette.danger }]}>再生できませんでした: {playbackError}</Text>
      ) : null}

      {ready ? (
        <View style={styles.countLine}>
          <Text testID="search-result-count" style={[styles.count, { color: palette.textSecondary }]}>
            {hasFilters ? `${results.length}曲` : `全${results.length}曲`}
          </Text>
          {hasFilters ? (
            <Tappable
              testID="search-clear-filters"
              accessibilityLabel="絞り込みを解除"
              style={styles.clearButton}
              onPress={() => setFilters(EMPTY_SONG_SEARCH_FILTERS)}
            >
              <Text style={[styles.clearLabel, { color: palette.accent }]}>絞り込みを解除</Text>
            </Tappable>
          ) : null}
        </View>
      ) : null}

      {ready && results.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>見つかりませんでした</Text>
          <Text style={[styles.emptyHint, { color: palette.textSecondary }]}>
            言葉を短くするか、元号を「すべて」に戻してみてください。
          </Text>
        </View>
      ) : null}

      {ready
        ? view.groups.map((group) => (
            <GroupedSection
              key={group.key}
              header={`${group.label}（${group.songs.length}曲）`}
              separatorInset={SONG_ROW_SEPARATOR_INSET}
            >
              {group.songs.map((song) => (
                <SongRow
                  key={song.id}
                  song={song}
                  isCurrent={library.currentSongId === song.id}
                  // only the current row shows playing; the others need not redraw on play/pause
                  isPlaying={library.currentSongId === song.id && library.isPlaying}
                  downloadMark={library.getDownloadMark(song)}
                  onPress={stable(`play-${song.id}`, () =>
                    playChoice.ask(songPlayTarget(song), (source) => void playSong(song, source))
                  )}
                  onMore={stable(`more-${song.id}`, () => setMenuSong(song))}
                />
              ))}
            </GroupedSection>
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
  searchWrap: {
    paddingHorizontal: PAGE_INSET,
    paddingTop: 8,
  },
  chipRow: {
    gap: 8,
    paddingHorizontal: PAGE_INSET,
    paddingTop: 4,
  },
  message: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 12,
  },
  countLine: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: MIN_TOUCH,
    paddingLeft: PAGE_INSET + 4,
    paddingRight: PAGE_INSET - 8,
  },
  count: {
    ...type.footnote,
  },
  clearButton: {
    justifyContent: "center",
    minHeight: MIN_TOUCH,
    paddingHorizontal: 8,
  },
  clearLabel: {
    ...type.subheadline,
    fontWeight: "600",
  },
  empty: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: PAGE_INSET * 2,
    paddingVertical: 40,
  },
  emptyTitle: {
    ...type.headline,
  },
  emptyHint: {
    ...type.subheadline,
    textAlign: "center",
  },
});

import * as ExpoRouter from "expo-router";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../fonts/Text";

import { SongManifestItem } from "../../domain/manifest";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Tappable } from "../ios/Tappable";
import { PlayingBars } from "../motion/PlayingBars";
import { MIN_TOUCH, PAGE_INSET, type } from "../ios/typography";
import { SongArtwork } from "./SongArtwork";

export type SongDownloadMark = "downloaded" | "downloading" | "failed" | "update" | null;

type Props = {
  song: SongManifestItem;
  isCurrent?: boolean;
  isPlaying?: boolean;
  downloadMark?: SongDownloadMark;
  /** Shown instead of the default year line (e.g. "1曲目"). */
  subtitle?: string;
  onPress: () => void;
  onMore: () => void;
  /** Defaults to `song-row-<id>`; pass one when the same song can appear twice. */
  testID?: string;
  /** One-tap "歌詞" button (opens the lyrics page). Shown unless set to false. */
  showLyricsButton?: boolean;
};

function openLyrics(songId: string) {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  router?.push(`/lyrics/${songId}` as never);
}

export const SONG_ROW_SEPARATOR_INSET = PAGE_INSET + 48 + 12;

/**
 * A song in a list. Tapping anywhere plays it; "…" opens every other action.
 * One large target + one secondary target, instead of six tiny buttons.
 */
export const SongRow = memo(function SongRow({
  song,
  isCurrent = false,
  isPlaying = false,
  downloadMark = null,
  subtitle,
  onPress,
  onMore,
  testID,
  showLyricsButton = true,
}: Props) {
  const { palette } = useAppSettings();
  const credits = song.credits?.join(" / ");
  return (
    <View style={styles.row}>
      <Tappable
        testID={testID ?? `song-row-${song.id}`}
        accessibilityLabel={`${song.title}、${song.yearLabel ?? ""}。押すと再生`}
        accessibilityState={{ selected: isCurrent }}
        feedback="highlight"
        highlightColor={palette.pressedBackground}
        style={styles.main}
        onPress={onPress}
      >
        <SongArtwork songId={song.id} />
        <View style={styles.texts}>
          <View style={styles.titleLine}>
            {isCurrent ? <PlayingBars playing={isPlaying} color={palette.accent} size={14} /> : null}
            <Text
              numberOfLines={1}
              style={[styles.title, { color: isCurrent ? palette.accent : palette.textPrimary }]}
            >
              {song.title}
            </Text>
          </View>
          <Text numberOfLines={1} style={[styles.sub, { color: palette.textSecondary }]}>
            {subtitle ?? song.yearLabel ?? song.id.toUpperCase()}
          </Text>
          {credits && !subtitle ? (
            <Text numberOfLines={1} style={[styles.credits, { color: palette.textSecondary }]}>
              {credits}
            </Text>
          ) : null}
        </View>
        {downloadMark ? (
          <IconifyIcon
            name={downloadMark === "failed" ? "cancel" : downloadMark === "update" ? "refresh" : "downloaded"}
            size={16}
            color={
              downloadMark === "failed"
                ? palette.danger
                : downloadMark === "downloading"
                  ? palette.accent
                  : palette.textTertiary
            }
          />
        ) : null}
      </Tappable>
      {showLyricsButton ? (
        <Tappable
          testID={testID ? `${testID}-lyrics` : `song-lyrics-${song.id}`}
          accessibilityLabel={`${song.title}の歌詞を見る`}
          feedback="scale"
          style={styles.lyricsTouch}
          onPress={() => openLyrics(song.id)}
        >
          <View style={[styles.lyricsPill, { backgroundColor: palette.surfaceStrong }]}>
            <IconifyIcon name="lyrics" size={14} color={palette.accent} />
            <Text style={[styles.lyricsLabel, { color: palette.accent }]}>歌詞</Text>
          </View>
        </Tappable>
      ) : null}
      <Tappable
        testID={testID ? `${testID}-more` : `song-more-${song.id}`}
        accessibilityLabel={`${song.title}のその他の操作`}
        style={styles.more}
        onPress={onMore}
      >
        <IconifyIcon name="more" size={22} color={palette.textSecondary} />
      </Tappable>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    alignItems: "stretch",
    flexDirection: "row",
  },
  main: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 12,
    minHeight: 68,
    paddingLeft: PAGE_INSET,
    paddingVertical: 8,
  },
  texts: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  titleLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
  },
  title: {
    ...type.body,
    flexShrink: 1,
    fontWeight: "500",
  },
  sub: {
    ...type.footnote,
  },
  credits: {
    ...type.footnote,
  },
  lyricsTouch: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    paddingLeft: 6,
  },
  lyricsPill: {
    alignItems: "center",
    borderRadius: 15,
    flexDirection: "row",
    gap: 3,
    height: 30,
    paddingHorizontal: 9,
  },
  lyricsLabel: {
    ...type.footnote,
    fontWeight: "700",
  },
  more: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: MIN_TOUCH,
    width: MIN_TOUCH,
  },
});

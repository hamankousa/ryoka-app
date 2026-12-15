import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { SongManifestItem } from "../../domain/manifest";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { songCardSubtitle } from "../../features/songs/shelves";
import { Text } from "../fonts/Text";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Tappable } from "../ios/Tappable";
import { type } from "../ios/typography";
import { SongArtwork } from "./SongArtwork";

type Props = {
  song: SongManifestItem;
  size?: number;
  isCurrent?: boolean;
  isPlaying?: boolean;
  testID?: string;
  onPress: () => void;
  /** Long press opens the song menu, as in music apps. */
  onMore?: () => void;
};

/** A song as an album-style tile for horizontal shelves: cover, then title and year. */
export const SongCard = memo(function SongCard({ song, size = 148, isCurrent = false, isPlaying = false, testID, onPress, onMore }: Props) {
  const { palette } = useAppSettings();
  return (
    <Tappable
      testID={testID ?? `song-card-${song.id}`}
      accessibilityLabel={`${song.title}、${song.yearLabel ?? ""}。押すと再生${onMore ? "、長押しでその他の操作" : ""}`}
      feedback="scale"
      style={[styles.card, { width: size }]}
      onPress={onPress}
      onLongPress={onMore}
      delayLongPress={380}
    >
      <View>
        <SongArtwork songId={song.id} size={size} large title={song.title} radius={10} />
        {isCurrent ? (
          <View style={[styles.nowBadge, { backgroundColor: palette.accent }]}>
            <IconifyIcon name={isPlaying ? "speaker" : "pause"} size={13} color="#FFFFFF" />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[styles.title, { color: isCurrent ? palette.accent : palette.textPrimary }]}>
        {song.title}
      </Text>
      <Text numberOfLines={1} style={[styles.sub, { color: palette.textSecondary }]}>
        {songCardSubtitle(song)}
      </Text>
    </Tappable>
  );
});

const styles = StyleSheet.create({
  card: {
    gap: 2,
  },
  nowBadge: {
    alignItems: "center",
    borderRadius: 14,
    bottom: 8,
    height: 28,
    justifyContent: "center",
    position: "absolute",
    right: 8,
    width: 28,
  },
  title: {
    ...type.subheadline,
    fontWeight: "600",
    marginTop: 6,
  },
  sub: {
    ...type.footnote,
  },
});

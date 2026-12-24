import { useCallback, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { getAvailableAudioSources, SongManifestItem } from "../../domain/manifest";
import { AudioSource } from "../../features/player/playerStore";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { Text } from "../fonts/Text";
import { IconifyIcon } from "../icons/IconifyIcon";
import { ActionSheet } from "../ios/ActionSheet";
import { Tappable } from "../ios/Tappable";
import { PAGE_INSET, type } from "../ios/typography";
import { SongArtwork } from "./SongArtwork";

type Target = {
  title: string;
  subtitle?: string;
  songId?: string;
  /** The sources the song has (others are shown as missing). Leave out for several songs. */
  sources?: AudioSource[];
};
type Pending = Target & { onChoose: (source: AudioSource) => void };

/** The two big buttons. 耳コピ (the transcribed melody) is a smaller row below, for songs that have it. */
const CHOICES: Array<{ source: AudioSource; label: string; hint: string; icon: "sourceVocal" | "sourcePiano" }> = [
  { source: "vocal", label: "歌", hint: "歌声入りで聴く", icon: "sourceVocal" },
  { source: "piano", label: "ピアノ", hint: "伴奏に合わせて歌う", icon: "sourcePiano" },
];

/** What to ask about one song: its title, artwork and the sources it has. */
export function songPlayTarget(song: SongManifestItem): Target {
  return { title: song.title, songId: song.id, sources: getAvailableAudioSources(song) };
}

/**
 * Asks "歌 or ピアノ?" (or 耳コピ, when the song has it) every time a song is started from a list.
 * Usage: `const playChoice = usePlayChoice();` then `playChoice.ask(songPlayTarget(song), (source) => play(source))`
 * and render `{playChoice.sheet}` once in the screen.
 */
export function usePlayChoice() {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;

  const ask = useCallback((target: Target, onChoose: (source: AudioSource) => void) => {
    setPending({ ...target, onChoose });
  }, []);

  const choose = useCallback((source: AudioSource) => {
    const current = pendingRef.current;
    setPending(null);
    current?.onChoose(source);
  }, []);

  const close = useCallback(() => setPending(null), []);

  const sheet = useMemo(
    () => <PlayChoiceSheet target={pending} onChoose={choose} onClose={close} />,
    [choose, close, pending]
  );

  return { ask, sheet };
}

function PlayChoiceSheet({
  target,
  onChoose,
  onClose,
}: {
  target: Target | null;
  onChoose: (source: AudioSource) => void;
  onClose: () => void;
}) {
  const { palette } = useAppSettings();
  const sources = target?.sources;
  const hasNone = sources !== undefined && sources.length === 0;
  return (
    <ActionSheet
      visible={target !== null}
      onClose={onClose}
      testID="play-choice-sheet"
      title={target?.title}
      subtitle={hasNone ? "この曲には音源（歌・ピアノ）がありません。" : target?.subtitle ?? "どちらで再生しますか？"}
      headerAccessory={target?.songId ? <SongArtwork songId={target.songId} size={52} /> : undefined}
    >
      <View style={styles.row}>
        {CHOICES.map((choice) => {
          const available = sources === undefined || sources.includes(choice.source);
          const filled = available && choice.source === "vocal";
          return (
            <Tappable
              key={choice.source}
              testID={`play-choice-${choice.source}`}
              accessibilityLabel={available ? `${choice.label}で再生` : `${choice.label}はありません`}
              accessibilityState={{ disabled: !available }}
              disabled={!available}
              feedback="scale"
              style={[
                styles.choice,
                { backgroundColor: filled ? palette.accent : palette.surfaceBackground },
                !available && styles.unavailable,
              ]}
              onPress={() => onChoose(choice.source)}
            >
              <IconifyIcon name={choice.icon} size={30} color={filled ? "#FFFFFF" : available ? palette.accent : palette.textSecondary} />
              <Text style={[styles.label, { color: filled ? "#FFFFFF" : palette.textPrimary }]}>
                {choice.label}
              </Text>
              <Text style={[styles.hint, { color: filled ? "rgba(255,255,255,0.85)" : palette.textSecondary }]}>
                {available ? choice.hint : "この曲にはありません"}
              </Text>
            </Tappable>
          );
        })}
      </View>
      {sources?.includes("transcribed") ? (
        <Tappable
          testID="play-choice-transcribed"
          accessibilityLabel="耳コピで再生。楽譜と歌の録音から機械が作った旋律で、まちがいを含みます"
          feedback="scale"
          style={[styles.extra, { backgroundColor: palette.surfaceBackground }]}
          onPress={() => onChoose("transcribed")}
        >
          <IconifyIcon name="musicNote" size={22} color={palette.accent} />
          <View style={styles.extraText}>
            <Text style={[styles.extraLabel, { color: palette.textPrimary }]}>耳コピ</Text>
            <Text style={[styles.hint, styles.extraHint, { color: palette.textSecondary }]}>
              楽譜と歌の録音から機械が作った旋律（まちがいを含みます）
            </Text>
          </View>
        </Tappable>
      ) : null}
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 12,
    marginTop: 4,
    paddingHorizontal: PAGE_INSET - 8,
  },
  choice: {
    alignItems: "center",
    borderRadius: 18,
    flex: 1,
    gap: 4,
    justifyContent: "center",
    minHeight: 120,
    paddingHorizontal: 8,
    paddingVertical: 16,
  },
  label: {
    ...type.title3,
  },
  unavailable: {
    opacity: 0.45,
  },
  extra: {
    alignItems: "center",
    borderRadius: 18,
    flexDirection: "row",
    gap: 12,
    marginHorizontal: PAGE_INSET - 8,
    marginTop: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  extraText: {
    flex: 1,
    gap: 2,
  },
  extraLabel: {
    ...type.headline,
  },
  extraHint: {
    textAlign: "left",
  },
  hint: {
    ...type.footnote,
    textAlign: "center",
  },
});

import { useCallback, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { AudioSource } from "../../features/player/playerStore";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { Text } from "../fonts/Text";
import { IconifyIcon } from "../icons/IconifyIcon";
import { ActionSheet } from "../ios/ActionSheet";
import { Tappable } from "../ios/Tappable";
import { PAGE_INSET, type } from "../ios/typography";
import { SongArtwork } from "./SongArtwork";

type Target = { title: string; subtitle?: string; songId?: string };
type Pending = Target & { onChoose: (source: AudioSource) => void };

const CHOICES: Array<{ source: AudioSource; label: string; hint: string; icon: "sourceVocal" | "sourcePiano" }> = [
  { source: "vocal", label: "歌", hint: "歌声入りで聴く", icon: "sourceVocal" },
  { source: "piano", label: "ピアノ", hint: "伴奏に合わせて歌う", icon: "sourcePiano" },
];

/**
 * Asks "歌 or ピアノ?" every time a song is started from a list.
 * Usage: `const playChoice = usePlayChoice();` then `playChoice.ask({ title, songId }, (source) => play(source))`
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
  return (
    <ActionSheet
      visible={target !== null}
      onClose={onClose}
      testID="play-choice-sheet"
      title={target?.title}
      subtitle={target?.subtitle ?? "どちらで再生しますか？"}
      headerAccessory={target?.songId ? <SongArtwork songId={target.songId} size={52} /> : undefined}
    >
      <View style={styles.row}>
        {CHOICES.map((choice) => (
          <Tappable
            key={choice.source}
            testID={`play-choice-${choice.source}`}
            accessibilityLabel={`${choice.label}で再生`}
            feedback="scale"
            style={[styles.choice, { backgroundColor: choice.source === "vocal" ? palette.accent : palette.surfaceBackground }]}
            onPress={() => onChoose(choice.source)}
          >
            <IconifyIcon name={choice.icon} size={30} color={choice.source === "vocal" ? "#FFFFFF" : palette.accent} />
            <Text style={[styles.label, { color: choice.source === "vocal" ? "#FFFFFF" : palette.textPrimary }]}>
              {choice.label}
            </Text>
            <Text style={[styles.hint, { color: choice.source === "vocal" ? "rgba(255,255,255,0.85)" : palette.textSecondary }]}>
              {choice.hint}
            </Text>
          </Tappable>
        ))}
      </View>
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
  hint: {
    ...type.footnote,
    textAlign: "center",
  },
});

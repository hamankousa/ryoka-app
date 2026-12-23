import { Fragment, memo, useEffect, useMemo, useState } from "react";
import { LayoutChangeEvent, Platform, Text as PlainText, StyleSheet, View, useWindowDimensions } from "react-native";

import { AppFontKey, cssFontStack, resolveFontFamily } from "../../domain/appFonts";
import {
  LyricPhrase,
  LyricPosition,
  buildLyricPhrases,
  findLyricPosition,
  joinSyllables,
  lineWidthInChars,
  spaceSyllables,
} from "../../domain/lyricPhrases";
import {
  MidiPitchGuideNote,
  assignWordRows,
  barWord,
  buildMidiPitchGuideFrame,
  sungNotesOnly,
} from "../../domain/midiPitchGuide";
import { Text } from "../fonts/Text";

type SubscribePosition = (listener: (positionSec: number) => void) => () => void;

type Props = {
  /** The notes of the melody that plays; with their syllables when the file has the words. */
  notes: MidiPitchGuideNote[];
  positionSec: number;
  /** The position at every frame (positionSec comes only a few times a second). */
  subscribePosition?: SubscribePosition;
  durationSec?: number;
  lookAheadSec?: number;
  /** The font chosen for lyrics in the settings. */
  lyricsFont?: AppFontKey;
};

/** On the song-tinted background of the player, which is always dark. */
export const LYRIC_GUIDE_COLORS = {
  /** Already sung. */
  sung: "#FFFFFF",
  /** Being sung now. */
  active: "#FFE27A",
  /** Still to come. */
  ahead: "rgba(255,255,255,0.42)",
};
const BAR_COLORS = {
  past: "rgba(255,255,255,0.3)",
  active: LYRIC_GUIDE_COLORS.active,
  ahead: "rgba(255,255,255,0.8)",
};
const LINE_FONT_MAX = 34;
const LINE_FONT_MIN = 15;
const NEXT_LINE_FONT_MAX = 18;
/** How much of the past stays on screen: enough to see the note that was just sung. */
const LOOK_BEHIND_SEC = 1.5;
const DEFAULT_LOOK_AHEAD_SEC = 5;
const WORD_FONT = 14;
/** How far a syllable is lifted for each row it is written above the first (see assignWordRows). */
const WORD_ROW_STEP = 15;

function lyricsFontFamily(font: AppFontKey) {
  if (Platform.OS === "web") {
    return cssFontStack(font, "serif");
  }
  // the lyrics are set in a mincho face everywhere else in the app
  return resolveFontFamily(font, "normal") ?? (Platform.OS === "ios" ? "Hiragino Mincho ProN" : "serif");
}

function samePosition(a: LyricPosition | null, b: LyricPosition | null) {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.phraseIndex === b.phraseIndex &&
      a.sungCount === b.sungCount &&
      a.activeIndex === b.activeIndex)
  );
}

/** The largest size at which the line still fits the width, between the two limits. */
function fitFontSize(line: string, widthPx: number, max: number, min: number) {
  const chars = Math.max(1, lineWidthInChars(line));
  return Math.max(min, Math.min(max, Math.floor(widthPx / chars)));
}

/**
 * The words as in karaoke: the line being sung, filling in syllable by syllable, and the next
 * line under it. Drawn again only when the singing reaches another syllable, not at every frame.
 */
const LyricLines = memo(function LyricLines({
  phrases,
  positionSec,
  subscribePosition,
  widthPx,
  fontFamily,
}: {
  phrases: LyricPhrase[];
  positionSec: number;
  subscribePosition?: SubscribePosition;
  widthPx: number;
  fontFamily: string;
}) {
  const [live, setLive] = useState<LyricPosition | null>(null);
  useEffect(() => {
    setLive(null);
    if (!subscribePosition) {
      return undefined;
    }
    return subscribePosition((sec) => {
      setLive((before) => {
        const now = findLyricPosition(phrases, sec);
        return samePosition(before, now) ? before : now;
      });
    });
  }, [phrases, subscribePosition]);
  const where = live ?? findLyricPosition(phrases, positionSec);
  const phrase = where ? phrases[where.phraseIndex] : undefined;
  const next = where ? phrases[where.phraseIndex + 1] : undefined;
  const syllables = useMemo(() => (phrase ? spaceSyllables(phrase.syllables) : []), [phrase]);
  if (!where || !phrase) {
    return null;
  }
  const fontSize = fitFontSize(syllables.join(""), widthPx, LINE_FONT_MAX, LINE_FONT_MIN);
  const nextLine = next ? joinSyllables(next.syllables) : "";
  const nextFontSize = fitFontSize(nextLine, widthPx, NEXT_LINE_FONT_MAX, 12);

  return (
    <View style={styles.lines}>
      <PlainText
        testID="mini-player-guide-line"
        accessibilityRole="text"
        numberOfLines={1}
        style={[styles.line, { fontFamily, fontSize, lineHeight: Math.round(fontSize * 1.4) }]}
      >
        {syllables.map((text, index) => (
          <PlainText
            key={index}
            testID={`mini-player-guide-syllable-${index}`}
            style={{
              color:
                index === where.activeIndex
                  ? LYRIC_GUIDE_COLORS.active
                  : index < where.sungCount
                    ? LYRIC_GUIDE_COLORS.sung
                    : LYRIC_GUIDE_COLORS.ahead,
            }}
          >
            {text}
          </PlainText>
        ))}
      </PlainText>
      {next ? (
        <PlainText
          testID="mini-player-guide-next-line"
          numberOfLines={1}
          style={[
            styles.nextLine,
            { fontFamily, fontSize: nextFontSize, lineHeight: Math.round(nextFontSize * 1.4) },
          ]}
        >
          {nextLine}
        </PlainText>
      ) : (
        <View style={styles.nextLineGap} />
      )}
    </View>
  );
});

/** The melody as bars moving under a playhead, each with its syllable above it. */
const PitchLane = memo(function PitchLane({
  notes,
  positionSec,
  subscribePosition,
  durationSec,
  lookAheadSec = DEFAULT_LOOK_AHEAD_SEC,
  widthPx,
  fontFamily,
}: {
  notes: MidiPitchGuideNote[];
  positionSec: number;
  subscribePosition?: SubscribePosition;
  durationSec?: number;
  lookAheadSec?: number;
  widthPx: number;
  fontFamily: string;
}) {
  const [live, setLive] = useState<number | null>(null);
  useEffect(() => {
    if (!subscribePosition) {
      setLive(null);
      return undefined;
    }
    return subscribePosition(setLive);
  }, [subscribePosition]);
  const shownSec = live ?? positionSec;
  const frame = useMemo(
    () => buildMidiPitchGuideFrame(notes, shownSec, { durationSec, lookAheadSec, lookBehindSec: LOOK_BEHIND_SEC }),
    [durationSec, lookAheadSec, notes, shownSec],
  );
  // the syllables of quick notes would cover each other: those are written one row higher
  const wordRows = useMemo(
    () => assignWordRows(notes, ((LOOK_BEHIND_SEC + lookAheadSec) / Math.max(1, widthPx)) * (WORD_FONT + 1)),
    [lookAheadSec, notes, widthPx],
  );

  return (
    <View style={styles.lane}>
      <View style={styles.laneInner}>
        {frame.bars.map((bar, index) => {
          const color = bar.isActive ? BAR_COLORS.active : bar.isPast ? BAR_COLORS.past : BAR_COLORS.ahead;
          const left = `${bar.leftRatio * 100}%` as const;
          const top = `${bar.topRatio * 100}%` as const;
          // a bar already cut off at the left edge would carry its syllable along the edge
          const word = bar.startSec >= frame.windowStartSec ? barWord(bar.lyric) : "";
          return (
            <Fragment key={`${bar.noteNumber}:${bar.startSec}`}>
              <View
                testID={`mini-player-guide-bar-${index}`}
                style={[
                  styles.bar,
                  {
                    left,
                    top,
                    width: `${bar.widthRatio * 100}%`,
                    height: `${bar.heightRatio * 100}%`,
                    backgroundColor: color,
                  },
                ]}
              />
              {word ? (
                <PlainText
                  testID={`mini-player-guide-bar-word-${index}`}
                  numberOfLines={1}
                  style={[
                    styles.word,
                    { color, fontFamily, left, top, marginTop: -20 - (wordRows.get(bar.startSec) ?? 0) * WORD_ROW_STEP },
                  ]}
                >
                  {word}
                </PlainText>
              ) : null}
            </Fragment>
          );
        })}
      </View>
      <View
        testID="mini-player-guide-playhead"
        style={[styles.playhead, { left: `${frame.playheadRatio * 100}%` }]}
      />
    </View>
  );
});

/**
 * 音程: the words of the song over its melody. The line being sung fills in as the melody
 * reaches each syllable, and below it the notes pass as bars, so both what to sing and how high
 * can be read at once. A melody without words (the ones transcribed from recordings) shows the
 * bars alone.
 */
export const LyricGuidePanel = memo(function LyricGuidePanel({
  notes,
  positionSec,
  subscribePosition,
  durationSec,
  lookAheadSec,
  lyricsFont = "system",
}: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent) => setMeasuredWidth(event.nativeEvent.layout.width);
  // before the first layout: the sheet's own margins are about 24 on each side
  const widthPx = (measuredWidth > 0 ? measuredWidth : windowWidth - 48) - 8;
  const melody = useMemo(() => sungNotesOnly(notes), [notes]);
  const phrases = useMemo(() => buildLyricPhrases(melody), [melody]);
  const fontFamily = useMemo(() => lyricsFontFamily(lyricsFont), [lyricsFont]);

  return (
    <View testID="mini-player-guide-panel" style={styles.root} onLayout={onLayout}>
      {phrases.length > 0 ? (
        <LyricLines
          phrases={phrases}
          positionSec={positionSec}
          subscribePosition={subscribePosition}
          widthPx={widthPx}
          fontFamily={fontFamily}
        />
      ) : melody.length > 0 ? (
        <View style={styles.lines}>
          <Text testID="mini-player-guide-no-words" style={styles.noWords}>
            この旋律には歌詞の位置の情報がないため、{"\n"}音の高さだけを表示しています
          </Text>
        </View>
      ) : (
        <View style={styles.lines} />
      )}
      <PitchLane
        notes={melody}
        positionSec={positionSec}
        subscribePosition={subscribePosition}
        durationSec={durationSec}
        lookAheadSec={lookAheadSec}
        widthPx={widthPx}
        fontFamily={fontFamily}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    gap: 10,
    paddingBottom: 6,
  },
  lines: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 86,
  },
  line: {
    fontWeight: "600",
    textAlign: "center",
  },
  nextLine: {
    color: LYRIC_GUIDE_COLORS.ahead,
    marginTop: 4,
    textAlign: "center",
  },
  nextLineGap: {
    height: 29,
  },
  noWords: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
  },
  lane: {
    backgroundColor: "rgba(0,0,0,0.22)",
    borderRadius: 18,
    flex: 1,
    minHeight: 120,
    overflow: "hidden",
  },
  laneInner: {
    bottom: 12,
    left: 0,
    position: "absolute",
    right: 0,
    // room for the syllables of the highest note, three rows of them
    top: 56,
  },
  bar: {
    borderRadius: 5,
    maxHeight: 14,
    minHeight: 5,
    position: "absolute",
  },
  word: {
    fontSize: WORD_FONT,
    lineHeight: 18,
    position: "absolute",
  },
  playhead: {
    backgroundColor: "rgba(255,255,255,0.85)",
    bottom: 0,
    marginLeft: -1,
    position: "absolute",
    top: 0,
    width: 2,
  },
});

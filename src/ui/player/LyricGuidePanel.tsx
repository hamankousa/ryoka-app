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
import { MidiChord, MidiHarmony, chordLabelsIn } from "../../domain/midiHarmony";
import {
  MidiPitchGuideBar,
  MidiPitchGuideNote,
  assignNoteNames,
  assignWordRows,
  barWord,
  buildMidiPitchGuideFrame,
  noteKey,
  sungNotesOnly,
} from "../../domain/midiPitchGuide";
import { NoteNaming, noteName } from "../../domain/noteNames";
import { Text } from "../fonts/Text";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Tappable } from "../ios/Tappable";

type SubscribePosition = (listener: (positionSec: number) => void) => () => void;

type Props = {
  /** The notes of the melody that plays; with their syllables when the file has the words. */
  notes: MidiPitchGuideNote[];
  /** The key (how notes are spelled) and the chords; the chords may be a guess (estimated). */
  harmony?: MidiHarmony;
  /** How the notes are written: ドレミ, CDE or ハニホ. */
  noteNaming?: NoteNaming;
  /** The estimated chords sound under the melody, and the way to turn that on and off. */
  chordsEnabled?: boolean;
  onChordsEnabledChange?: (enabled: boolean) => void;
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
/** Room above the highest bar for its syllables, three rows of them. */
const LANE_WORD_ROOM = 56;
/** The strip along the top of the lane that the chords move through. */
const CHORD_STRIP = 26;
/** A lane lower than this has no room for the chords next to the words and the bars. */
const MIN_LANE_FOR_CHORDS = 120;
/** And lower than this, none for the names of the notes. */
const MIN_LANE_FOR_NAMES = 80;
const MAX_BAR_HEIGHT = 14;
const MIN_BAR_HEIGHT = 5;
const NAME_FONT = 11;
const NAME_LINE = 13;
const CHORD_FONT = 14;
const NO_CHORDS: MidiChord[] = [];

function lyricsFontFamily(font: AppFontKey) {
  if (Platform.OS === "web") {
    return cssFontStack(font, "serif");
  }
  // the lyrics are set in a mincho face everywhere else in the app
  return resolveFontFamily(font, "normal") ?? (Platform.OS === "ios" ? "Hiragino Mincho ProN" : "serif");
}

/** About how wide the name of a note is drawn: letters, the accidental and the small ァ take less. */
function nameWidthPx(name: string) {
  return Array.from(name).reduce((width, char) => width + (/[♯♭ァA-G]/.test(char) ? 0.75 : 1) * NAME_FONT, 2);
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
    // an introduction or an interlude: no line, but the bars keep their place
    return <View style={styles.lines} />;
  }
  const fontSize = fitFontSize(syllables.join(""), widthPx, LINE_FONT_MAX, LINE_FONT_MIN);
  const nextLine = next ? joinSyllables(next.syllables) : "";
  const nextFontSize = fitFontSize(nextLine, widthPx, NEXT_LINE_FONT_MAX, 12);

  return (
    <View style={styles.lines}>
      <PlainText
        testID="mini-player-guide-line"
        accessibilityRole="text"
        // the size is worked out to fit the width: the system's text size must not enlarge it
        allowFontScaling={false}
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
          allowFontScaling={false}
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
  harmony,
  noteNaming = "solfa",
  chordsEnabled = false,
  onChordsEnabledChange,
  positionSec,
  subscribePosition,
  durationSec,
  lookAheadSec = DEFAULT_LOOK_AHEAD_SEC,
  widthPx,
  fontFamily,
}: {
  notes: MidiPitchGuideNote[];
  harmony?: MidiHarmony;
  noteNaming?: NoteNaming;
  chordsEnabled?: boolean;
  onChordsEnabledChange?: (enabled: boolean) => void;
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
  // On a low screen the lane is low too: the room kept for syllables above the top bar gives way,
  // so that the bars still spread over some height instead of lying on one line.
  const [laneHeight, setLaneHeight] = useState(0);
  const onLayout = (event: LayoutChangeEvent) => setLaneHeight(event.nativeEvent.layout.height);
  const allChords = harmony?.chords ?? NO_CHORDS;
  const showsChords = allChords.length > 0 && laneHeight >= MIN_LANE_FOR_CHORDS;
  const showsNames = laneHeight >= MIN_LANE_FOR_NAMES;
  const strip = showsChords ? CHORD_STRIP : 0;
  // under the lowest bar: its name, or a little air
  const bottomRoom = showsNames ? 22 : 12;
  const wordRoom = laneHeight > 0 ? Math.min(LANE_WORD_ROOM, Math.max(22, Math.round(laneHeight * 0.3))) : LANE_WORD_ROOM;
  const frame = useMemo(
    () => buildMidiPitchGuideFrame(notes, shownSec, { durationSec, lookAheadSec, lookBehindSec: LOOK_BEHIND_SEC }),
    [durationSec, lookAheadSec, notes, shownSec],
  );
  // the syllables of quick notes would cover each other: those are written one row higher
  const wordRows = useMemo(
    () => assignWordRows(notes, ((LOOK_BEHIND_SEC + lookAheadSec) / Math.max(1, widthPx)) * (WORD_FONT + 1)),
    [lookAheadSec, notes, widthPx],
  );

  const fifths = harmony?.fifths ?? 0;
  const lanePx = widthPx + 8;
  const barsHeight = Math.max(1, laneHeight - wordRoom - strip - bottomRoom);
  const semitonePx = barsHeight / Math.max(1, frame.maxNote - frame.minNote + 1);
  const named = useMemo(() => {
    const secPerPx = (LOOK_BEHIND_SEC + lookAheadSec) / Math.max(1, lanePx);
    return assignNoteNames(notes, (note) => nameWidthPx(noteName(note, fifths, noteNaming)) * secPerPx, NAME_LINE / semitonePx);
  }, [fifths, lanePx, lookAheadSec, noteNaming, notes, semitonePx]);
  const pxPerSec = lanePx / Math.max(0.001, frame.windowEndSec - frame.windowStartSec);
  /** Where the name of a bar is written: under its middle, held at the edge while the bar passes it. */
  const placeName = (bar: MidiPitchGuideBar) => {
    if (!showsNames || !named.has(noteKey(bar))) {
      return null;
    }
    const name = noteName(bar.noteNumber, fifths, noteNaming);
    const width = nameWidthPx(name);
    const middle = ((bar.startSec + bar.endSec) / 2 - frame.windowStartSec) * pxPerSec - width / 2;
    const left = Math.max(1, middle);
    const isGone = left > middle && (bar.endSec - frame.windowStartSec) * pxPerSec < width;
    return isGone ? null : { name, left };
  };
  const nameTop = Math.min(MAX_BAR_HEIGHT, Math.max(MIN_BAR_HEIGHT, semitonePx * 0.84)) + 1;
  const chords = showsChords ? chordLabelsIn(allChords, frame.windowStartSec, frame.windowEndSec, shownSec) : [];

  // a bar keeps its key from frame to frame; two notes of the same pitch starting together get apart
  const seenKeys = new Set<string>();
  return (
    <View testID="mini-player-guide-lane" style={styles.lane} onLayout={onLayout}>
      {showsChords ? (
        <View testID="mini-player-guide-chords" style={styles.chordStrip}>
          {chords.map((chord, index) => (
            <PlainText
              key={chord.startSec}
              testID={`mini-player-guide-chord-${index}`}
              allowFontScaling={false}
              numberOfLines={1}
              style={[
                styles.chord,
                {
                  left: `${chord.leftRatio * 100}%`,
                  color: chord.isActive ? LYRIC_GUIDE_COLORS.active : "rgba(255,255,255,0.72)",
                  // the chord waiting at the edge gives way to the one that is about to replace it
                  opacity:
                    chords[index + 1] &&
                    (chords[index + 1].leftRatio - chord.leftRatio) * lanePx < chord.name.length * CHORD_FONT * 0.62 + 4
                      ? 0
                      : 1,
                },
              ]}
            >
              {chord.name}
            </PlainText>
          ))}
        </View>
      ) : null}
      <View style={[styles.laneInner, { top: wordRoom + strip, bottom: bottomRoom }]}>
        {frame.bars.map((bar, index) => {
          let key = noteKey(bar);
          const name = placeName(bar);
          while (seenKeys.has(key)) {
            key += "+";
          }
          seenKeys.add(key);
          const color = bar.isActive ? BAR_COLORS.active : bar.isPast ? BAR_COLORS.past : BAR_COLORS.ahead;
          const left = `${bar.leftRatio * 100}%` as const;
          const top = `${bar.topRatio * 100}%` as const;
          // a bar already cut off at the left edge would carry its syllable along the edge
          const word = bar.startSec >= frame.windowStartSec ? barWord(bar.lyric) : "";
          return (
            <Fragment key={key}>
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
              {name ? (
                <PlainText
                  testID={`mini-player-guide-bar-name-${index}`}
                  allowFontScaling={false}
                  numberOfLines={1}
                  style={[styles.noteName, { left: name.left, top, marginTop: nameTop, color }]}
                >
                  {name.name}
                </PlainText>
              ) : null}
              {word ? (
                <PlainText
                  testID={`mini-player-guide-bar-word-${index}`}
                  // their places are worked out for this size (see assignWordRows)
                  allowFontScaling={false}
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
      {showsChords && harmony?.accompaniment.length && onChordsEnabledChange ? (
        <Tappable
          testID="mini-player-guide-play-chords"
          accessibilityRole="switch"
          aria-checked={chordsEnabled}
          accessibilityLabel="推定したコードを伴奏として鳴らす"
          feedback="scale"
          hitSlop={{ top: 6, bottom: 12, left: 12, right: 8 }}
          style={[styles.chordSwitch, chordsEnabled ? styles.chordSwitchOn : null]}
          onPress={() => onChordsEnabledChange(!chordsEnabled)}
        >
          <IconifyIcon
            name="speaker"
            size={11}
            color={chordsEnabled ? LYRIC_GUIDE_COLORS.active : "rgba(255,255,255,0.7)"}
          />
          <PlainText
            testID="mini-player-guide-chord-source"
            allowFontScaling={false}
            style={[styles.chordSwitchText, chordsEnabled ? { color: LYRIC_GUIDE_COLORS.active } : null]}
          >
            {chordsEnabled ? "コード再生中（推定）" : "コードを鳴らす（推定）"}
          </PlainText>
        </Tappable>
      ) : showsChords ? (
        <PlainText testID="mini-player-guide-chord-source" allowFontScaling={false} style={styles.chordSource}>
          {harmony?.estimated ? "コードは推定" : "コードは楽譜どおり"}
        </PlainText>
      ) : null}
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
  harmony,
  noteNaming,
  chordsEnabled,
  onChordsEnabledChange,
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
        harmony={harmony}
        noteNaming={noteNaming}
        chordsEnabled={chordsEnabled}
        onChordsEnabledChange={onChordsEnabledChange}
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
    // on a low screen the bars get what room is left, and nothing reaches over the controls below
    overflow: "hidden",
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
    overflow: "hidden",
  },
  laneInner: {
    left: 0,
    position: "absolute",
    right: 0,
  },
  bar: {
    borderRadius: 5,
    maxHeight: MAX_BAR_HEIGHT,
    minHeight: MIN_BAR_HEIGHT,
    position: "absolute",
  },
  noteName: {
    fontSize: NAME_FONT,
    fontWeight: "600",
    lineHeight: NAME_LINE,
    position: "absolute",
  },
  chordStrip: {
    borderBottomColor: "rgba(255,255,255,0.14)",
    borderBottomWidth: StyleSheet.hairlineWidth,
    height: CHORD_STRIP,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  chord: {
    fontSize: CHORD_FONT,
    fontWeight: "700",
    lineHeight: CHORD_STRIP,
    paddingLeft: 4,
    position: "absolute",
  },
  chordSwitch: {
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.28)",
    borderRadius: 11,
    flexDirection: "row",
    gap: 4,
    height: 22,
    paddingHorizontal: 8,
    position: "absolute",
    right: 6,
    top: CHORD_STRIP + 4,
  },
  chordSwitchOn: {
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  chordSwitchText: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 10,
    lineHeight: 14,
  },
  chordSource: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 10,
    lineHeight: 14,
    position: "absolute",
    right: 8,
    top: CHORD_STRIP + 2,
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

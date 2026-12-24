import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  GestureResponderEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "../fonts/Text";
import { SvgXml } from "react-native-svg";
import { WebView } from "react-native-webview";
import { ScoreView } from "../score/ScoreView";
import { Appear } from "../motion/Appear";
import { DriftingLights } from "../motion/DriftingLights";
import { EASE_IN_OUT, SLIDE_MS, SWAP_MS, between, useEasedValue } from "../motion/motion";
import { PlayPauseIcon } from "../motion/PlayPauseIcon";
import { PlayRipple } from "../motion/PlayRipple";

import { SPRING_DEFAULT, SPRING_SHEET, rubberband, shouldDismissByProjection } from "../../domain/appleMotion";
import { ResolvedThemeMode } from "../../domain/appSettings";
import { AudioSourceKind, TranscribedConfidence } from "../../domain/manifest";
import { MidiHarmony } from "../../domain/midiHarmony";
import { MidiPitchGuideNote } from "../../domain/midiPitchGuide";
import { getThemePalette, ThemePalette } from "../../domain/themePalette";
import { lyricsWebViewNavigationProps } from "../../features/lyrics/lyricsWebView";
import { buildStyledLyricsHtml } from "../../features/lyrics/sanitizeLyricsInlineHtml";
import {
  MAX_TEMPO_RATE,
  MIN_TEMPO_RATE,
  ratioToTempoRate,
  tempoRateToRatio,
} from "../../features/player/midiTransport";
import { NATIVE_MIDI_VOICES } from "../../features/player/nativeMidiVoices";
import { CHORD_VOICES, CHORD_VOICE_LABELS, ChordVoice } from "../../domain/chordVoice";
import { NOTE_NAMINGS, NOTE_NAMING_LABELS, NoteNaming } from "../../domain/noteNames";
import { MidiTimbre } from "../../features/player/webMidiEngine";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Material } from "../ios/Material";
import { Tappable } from "../ios/Tappable";
import { useStablePanResponder } from "../gestures/useStablePanResponder";
import { MIN_TOUCH, PAGE_INSET, type } from "../ios/typography";
import { useReduceMotion } from "../ios/useReduceMotion";
import { getSongColors, SongArtwork } from "../songs/SongArtwork";
import { mixHex } from "../../domain/color";
import { DRUM_MODE_LABELS, DRUM_MODES, DrumMode } from "../../domain/midiPercussion";
import { LyricGuidePanel } from "./LyricGuidePanel";
import { MidiPitchGuide } from "./MidiPitchGuide";
import { useSafeInsets } from "../ios/useSafeInsets";
import { cssFontStack } from "../../domain/appFonts";
import { useAppFonts } from "../fonts/FontProvider";

type Props = {
  songId?: string;
  title?: string;
  sourceLabel?: string;
  loopMode?: "off" | "playlist" | "track";
  shuffleEnabled?: boolean;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  tempoRate: number;
  timbre: MidiTimbre;
  octaveShift: number;
  loopEnabled: boolean;
  canSeek: boolean;
  canLoop: boolean;
  canControlTempo: boolean;
  canControlTimbre: boolean;
  canControlOctave: boolean;
  midiNotes?: MidiPitchGuideNote[];
  /** The key and chords of the melody in midiNotes, for the 音程 panel. */
  midiHarmony?: MidiHarmony;
  /** The position at every frame, for the pitch guide only (positionSec comes a few times a second). */
  subscribeMidiPosition?: (listener: (positionSec: number) => void) => () => void;
  liquidGlassEnabled?: boolean;
  midiGuideLookAheadSec?: number;
  palette?: ThemePalette;
  resolvedTheme?: ResolvedThemeMode;
  yearLabel?: string;
  creditsText?: string;
  /** Why the song cannot play, for the reader; shown instead of the source line. */
  errorMessage?: string;
  /** Something to know about what plays (not an error), shown instead of the source line. */
  noticeMessage?: string;
  lyricsHtml?: string;
  /**
   * Score of the current song as page images; 楽譜 joins the switch above the lyrics when there
   * is one. (音程, the words over the pitch bars, joins it while a melody plays.)
   */
  scorePages?: string[];
  /** Downloaded score PDF (phone app), shown instead of the images so it works offline. */
  scoreOfflinePdf?: string;
  onSelectSource: (source: AudioSourceKind) => void;
  /**
   * The sources the current song has; a missing 歌 or ピアノ is greyed out (leave out for both).
   * With "transcribed" among them, the 楽譜｜耳コピ switch shows while the piano plays.
   */
  availableSources?: AudioSourceKind[];
  /** How much of the singing the transcribed melody (耳コピ) could follow; shown with its note. */
  transcribedConfidence?: TranscribedConfidence;
  isExpanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onTempoChange: (rate: number) => void;
  onTimbreChange: (timbre: MidiTimbre) => void;
  onOctaveShiftChange: (shift: number) => void;
  onLoopToggle: (enabled: boolean) => void;
  onCycleLoopMode?: () => void;
  onToggleShuffle?: () => void;
  /** Songs that play after this one ("次に再生"). */
  queue?: QueueEntry[];
  onPlayQueueIndex?: (index: number) => void;
  /** "…" on the Now Playing screen (song menu). */
  onMore?: () => void;
  /** Drum part of the MIDI (very low notes): shown only when the song has one. */
  drumMode?: DrumMode;
  hasDrums?: boolean;
  canControlDrums?: boolean;
  onDrumModeChange?: (mode: DrumMode) => void;
  /** The estimated chords sound under the melody. */
  chordsEnabled?: boolean;
  onChordsEnabledChange?: (enabled: boolean) => void;
  /** What they are played with. */
  chordVoice?: ChordVoice;
  onChordVoiceChange?: (voice: ChordVoice) => void;
  /** How the notes are written in the 音程 panel. */
  noteNaming?: NoteNaming;
  onNoteNamingChange?: (naming: NoteNaming) => void;
};

const TEMPO_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const WAVEFORM_TIMBRE_OPTIONS: Array<{ value: MidiTimbre; label: string }> = [
  { value: "piano", label: "ピアノ" },
  { value: "triangle", label: "三角波" },
  { value: "sine", label: "正弦波" },
  { value: "square", label: "矩形波" },
  { value: "sawtooth", label: "ノコギリ波" },
];
/** The Android app plays instruments of the device's synth, so it shows their names instead. */
const TIMBRE_OPTIONS =
  Platform.OS === "android"
    ? WAVEFORM_TIMBRE_OPTIONS.map((option) => ({ ...option, label: NATIVE_MIDI_VOICES[option.value].label }))
    : WAVEFORM_TIMBRE_OPTIONS;
const SWIPE_CLOSE_DISTANCE = 92;
const SWIPE_CLOSE_VELOCITY = 0.45;
const HORIZONTAL_DRAG_WEIGHT = 0.34;
/** Colors on the song-tinted Now Playing background (always dark, like music apps). */
const NP = {
  text: "#FFFFFF",
  sub: "rgba(255,255,255,0.68)",
  faint: "rgba(255,255,255,0.42)",
  track: "rgba(255,255,255,0.24)",
  fill: "rgba(255,255,255,0.86)",
  chip: "rgba(255,255,255,0.16)",
  card: "rgba(0,0,0,0.22)",
};
/** Fully transparent white: a color to fade to and from, where there is no fill. */
const NP_CLEAR = "rgba(255,255,255,0)";
/** The two-way switches are fixed in width (see styles.sourceTrack): 3px padding on each side. */
const SOURCE_SEGMENT_WIDTH = (156 - 6) / 2;
const READING_SEGMENT_WIDTH = (136 - 6) / 2;
/** With all three of 歌詞・楽譜・音程 the title needs the room: narrower, and without the icons. */
const READING_SEGMENT_WIDTH_OF_THREE = 52;
type ReadingPanel = "lyrics" | "score" | "guide";
const READING_LABELS: Record<ReadingPanel, string> = { lyrics: "歌詞", score: "楽譜", guide: "音程" };
const READING_ICONS = { lyrics: "lyrics", score: "score", guide: "musicNote" } as const;
const TOP_BAR_HEIGHT = 22 + 52;
const LYRICS_SIZES = [
  { label: "小", px: 18 },
  { label: "中", px: 22 },
  { label: "大", px: 27 },
];
// Remembered while the app is open.
let lastLyricsSizeIndex = 1;
const NO_NOTES: MidiPitchGuideNote[] = [];
/** Lyrics, score or 音程: whichever was shown last opens again next time. */
let lastReadingPanel: ReadingPanel = "lyrics";

export type QueueEntry = { song: { id: string; title: string; yearLabel?: string }; index: number };

/** Background gradient for a song: its era color, darkened toward the bottom. */
export function buildNowPlayingBackdrop(songId: string | undefined) {
  if (!songId) {
    return { top: "#3A3A3C", bottom: "#1C1C1E", glow: "#8E8E93", xml: "" };
  }
  const { base, light } = getSongColors(songId);
  const top = mixHex(base, "#000000", 0.18);
  const middle = mixHex(base, "#000000", 0.55);
  const bottom = mixHex(base, "#000000", 0.78);
  return {
    top,
    bottom,
    /** Color of the light that drifts across the background while the song plays. */
    glow: light,
    xml: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="np-bg" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="0.55" stop-color="${middle}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="100" height="100" fill="url(#np-bg)"/></svg>`,
  };
}

function formatTime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const min = Math.floor(s / 60);
  const sec = s % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

/**
 * Where on the element the tap landed. Phones give locationX; browsers do not for presses,
 * so work it out from the pointer position and the element's box.
 */
function tapOffsetX(event: GestureResponderEvent): number | undefined {
  const native = event.nativeEvent as { locationX?: number; clientX?: number; pageX?: number };
  if (typeof native.locationX === "number") {
    return native.locationX;
  }
  const target = event.currentTarget as unknown as { getBoundingClientRect?: () => { left: number } } | null;
  const box = target?.getBoundingClientRect?.();
  const x = typeof native.clientX === "number" ? native.clientX : native.pageX;
  if (box && typeof x === "number") {
    return x - box.left;
  }
  return undefined;
}

function resolveSeekPosition(locationX: number | undefined, trackWidth: number, durationSec: number) {
  if (typeof locationX !== "number" || !Number.isFinite(locationX) || trackWidth <= 0 || durationSec <= 0) {
    return null;
  }
  const ratio = Math.min(Math.max(locationX / trackWidth, 0), 1);
  return ratio * durationSec;
}

export function resolveSheetDragOffset(translationY: number, translationX: number) {
  const verticalOffset = translationY > 0 ? translationY : 0;
  const horizontalOffset = translationX > 0 ? translationX * HORIZONTAL_DRAG_WEIGHT : 0;
  return Math.max(0, verticalOffset, horizontalOffset);
}

/**
 * Close the player when the projected landing point of the flick passes half the
 * sheet (velocities in px/ms, as PanResponder reports them), or on an edge swipe right.
 */
export function shouldDismissSheetGesture({
  translationY,
  velocityY,
  translationX,
  velocityX,
  extent = 700,
}: {
  translationY: number;
  velocityY: number;
  translationX: number;
  velocityX: number;
  extent?: number;
}) {
  const byVertical = shouldDismissByProjection({ translation: translationY, velocity: velocityY * 1000, extent });
  const byHorizontal = translationX >= SWIPE_CLOSE_DISTANCE || velocityX >= SWIPE_CLOSE_VELOCITY;
  return byVertical || byHorizontal;
}

function sourceDisplay(sourceLabel?: string) {
  if (!sourceLabel) {
    return "";
  }
  if (sourceLabel.startsWith("Transcribed")) {
    return "耳コピ";
  }
  return sourceLabel.startsWith("Piano") ? "ピアノ" : "歌";
}

const CONFIDENCE_WORDS: Record<TranscribedConfidence, string> = { high: "高", medium: "中", low: "低" };

export function MiniPlayer({
  songId,
  title,
  sourceLabel,
  loopMode,
  shuffleEnabled = false,
  isPlaying,
  positionSec,
  durationSec,
  tempoRate,
  timbre,
  octaveShift,
  loopEnabled,
  canSeek,
  canLoop,
  canControlTempo,
  canControlTimbre,
  canControlOctave,
  midiNotes,
  midiHarmony,
  subscribeMidiPosition,
  midiGuideLookAheadSec = 5,
  palette = getThemePalette("light"),
  resolvedTheme = "light",
  yearLabel,
  creditsText,
  errorMessage,
  noticeMessage,
  lyricsHtml,
  scorePages,
  scoreOfflinePdf,
  onSelectSource,
  availableSources,
  transcribedConfidence,
  isExpanded,
  onExpand,
  onCollapse,
  onPlayPause,
  onPrev,
  onNext,
  onSeek,
  onTempoChange,
  onTimbreChange,
  onOctaveShiftChange,
  onLoopToggle,
  onCycleLoopMode,
  onToggleShuffle,
  queue = [],
  onPlayQueueIndex,
  onMore,
  drumMode = "taiko",
  hasDrums = false,
  canControlDrums = false,
  onDrumModeChange,
  chordsEnabled = false,
  onChordsEnabledChange,
  chordVoice = "melody",
  onChordVoiceChange,
  noteNaming = "solfa",
  onNoteNamingChange,
}: Props) {
  const insets = useSafeInsets();
  const { lyricsFont, textScale } = useAppFonts();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const nativeDriver = Platform.OS !== "web";

  const [seekWidth, setSeekWidth] = useState(0);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const [tempoWidth, setTempoWidth] = useState(0);
  // Lyrics are what people open the player for: show them straight away (no cover art).
  const [panel, setPanel] = useState<ReadingPanel | "queue">(lastReadingPanel);
  const showReading = (next: ReadingPanel) => {
    lastReadingPanel = next;
    setPanel(next);
  };
  const hasScore = (scorePages?.length ?? 0) > 0 || Boolean(scoreOfflinePdf);
  const hasMidiNotes = Boolean(midiNotes && midiNotes.length > 0);
  // 音程 is for a melody (piano or 耳コピ). It is offered from the moment one is chosen, before
  // its notes have arrived, so the panel does not flick to the lyrics between two songs.
  const hasGuide = hasMidiNotes || sourceDisplay(sourceLabel) === "ピアノ" || sourceDisplay(sourceLabel) === "耳コピ";
  const readingKinds = useMemo<ReadingPanel[]>(
    () => ["lyrics", ...(hasScore ? (["score"] as const) : []), ...(hasGuide ? (["guide"] as const) : [])],
    [hasGuide, hasScore],
  );
  const readingSegmentWidth = readingKinds.length > 2 ? READING_SEGMENT_WIDTH_OF_THREE : READING_SEGMENT_WIDTH;
  /**
   * Where the switch's thumb rests while the queue is open: the last panel chosen, if this song
   * has it. (Coming back from the queue sets the last one chosen itself, so that a choice this
   * song lacks for now, 音程 while the singing plays, is there again once it can be shown.)
   */
  const readingPanel: ReadingPanel = readingKinds.includes(lastReadingPanel) ? lastReadingPanel : "lyrics";
  /** What the big area shows now: a choice this song does not have falls back to the lyrics. */
  const shownPanel: ReadingPanel | "queue" =
    panel === "queue" ? "queue" : readingKinds.includes(panel) ? panel : "lyrics";
  const [lyricsSizeIndex, setLyricsSizeIndex] = useState(lastLyricsSizeIndex);
  const lyricsSize = LYRICS_SIZES[lyricsSizeIndex];
  const tempoRatioRef = useRef(0);
  const scrubStartRef = useRef(0);

  const ratio = durationSec > 0 ? Math.min(Math.max(positionSec / durationSec, 0), 1) : 0;
  const shownRatio = scrubRatio ?? ratio;
  const tempoRatio = useMemo(() => tempoRateToRatio(tempoRate), [tempoRate]);
  tempoRatioRef.current = tempoRatio;
  const effectiveLoopMode = loopMode ?? (loopEnabled ? "track" : "off");
  // 耳コピ (the melody written down from the vocal) is a MIDI file played with the piano's
  // sound: the 歌｜ピアノ switch stays on ピアノ, and 楽譜｜耳コピ below chooses which melody.
  const isTranscribed = sourceLabel?.startsWith("Transcribed") ?? false;
  const isPiano = isTranscribed || (sourceLabel?.startsWith("Piano") ?? false);
  const showMelodySwitch = isPiano && (availableSources?.includes("transcribed") ?? false);

  const inlineLyricsHtml = useMemo(
    () =>
      `<style>.lyrics-root rt{font-size:0.6em}.lyrics-root{font-family:${cssFontStack(lyricsFont, "serif").replace(/"/g, "'")};font-weight:400}.lyrics-root .song-header,.lyrics-root .song-year,.lyrics-root .song-title,.lyrics-root .song-credits{display:none}.lyrics-root .song-note{font-size:0.7em;font-weight:400;margin-bottom:0.8em}.lyrics-root .verse-label{opacity:0.6}</style>` +
      buildStyledLyricsHtml(lyricsHtml ?? "<p>歌詞を読み込み中...</p>", {
        textColor: NP.text,
        subTextColor: NP.sub,
        borderColor: "rgba(255,255,255,0.16)",
        lineHeight: 1.75,
        fontSizePx: Math.round(lyricsSize.px * textScale),
      }),
    [lyricsFont, lyricsHtml, lyricsSize.px, textScale],
  );

  // ---- sheet presentation: rises from the bottom and leaves the same way ----
  const sheetY = useRef(new Animated.Value(windowHeight)).current;
  const sheetHeightRef = useRef(windowHeight);
  const closingRef = useRef(false);
  const [modalVisible, setModalVisible] = useState(isExpanded);

  const springSheet = useCallback(
    (toValue: number, velocity: number, done?: () => void) => {
      if (reduceMotion) {
        sheetY.setValue(toValue);
        done?.();
        return;
      }
      Animated.spring(sheetY, {
        toValue,
        velocity,
        ...(velocity !== 0 ? SPRING_SHEET : SPRING_DEFAULT),
        useNativeDriver: nativeDriver,
        restDisplacementThreshold: 0.5,
        restSpeedThreshold: 0.5,
      }).start(({ finished }) => {
        if (finished) {
          done?.();
        }
      });
    },
    [nativeDriver, reduceMotion, sheetY],
  );

  const close = useCallback(
    (velocity = 0) => {
      if (closingRef.current) {
        return;
      }
      closingRef.current = true;
      springSheet(sheetHeightRef.current, velocity, () => {
        closingRef.current = false;
        setModalVisible(false);
        onCollapse();
      });
    },
    [onCollapse, springSheet],
  );

  useEffect(() => {
    if (isExpanded) {
      setPanel(lastReadingPanel);
      closingRef.current = false;
      setModalVisible(true);
      sheetY.setValue(sheetHeightRef.current);
      springSheet(0, 0);
    } else {
      setModalVisible(false);
      sheetY.setValue(sheetHeightRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExpanded]);

  useEffect(() => () => sheetY.stopAnimation(), [sheetY]);

  const scrimOpacity = sheetY.interpolate({
    inputRange: [0, windowHeight],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  const sheetPan = useStablePanResponder({
    // Take the finger as soon as it lands on the top area (buttons there take their own taps
    // first). Waiting for it to move was not enough on Android: no move was ever offered to
    // the sheet, so it could not be swiped down.
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (event, g) => {
      const fromTopEdge = event.nativeEvent.pageY <= insets.top + 140;
      const vertical = g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx);
      const horizontal = fromTopEdge && g.dx > 10 && Math.abs(g.dx) > Math.abs(g.dy);
      return vertical || horizontal;
    },
    onPanResponderGrant: () => sheetY.stopAnimation(),
    onPanResponderMove: (_e, g) => {
      const offset = resolveSheetDragOffset(g.dy, g.dx);
      sheetY.setValue(g.dy < 0 && offset === 0 ? rubberband(g.dy, sheetHeightRef.current) * 0.3 : offset);
    },
    onPanResponderRelease: (_e, g) => {
      const dismiss = shouldDismissSheetGesture({
        translationY: g.dy,
        velocityY: g.vy,
        translationX: g.dx,
        velocityX: g.vx,
        extent: sheetHeightRef.current,
      });
      if (dismiss) {
        close(Math.max(g.vy, 0.5));
      } else {
        springSheet(0, g.vy);
      }
    },
    onPanResponderTerminate: () => springSheet(0, 0),
  });

  // Swipe up on the mini player opens the full player.
  const miniPan = useStablePanResponder({
    onMoveShouldSetPanResponder: (_e, g) => g.dy < -10 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderRelease: (_e, g) => {
      if (g.dy < -24 || g.vy < -0.3) {
        onExpand();
      }
    },
  });

  // ---- scrubber: tap to jump, drag to scrub (1:1 with the finger) ----
  const handleSeekPress = (event: GestureResponderEvent) => {
    if (!canSeek) {
      return;
    }
    const next = resolveSeekPosition(tapOffsetX(event), seekWidth, durationSec);
    if (next !== null) {
      onSeek(next);
    }
  };

  const scrubPan = useStablePanResponder({
    onMoveShouldSetPanResponderCapture: (_e, g) => canSeek && Math.abs(g.dx) > 3 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: () => {
      scrubStartRef.current = ratio;
      setScrubRatio(ratio);
    },
    onPanResponderMove: (_e, g) => {
      if (seekWidth <= 0) {
        return;
      }
      setScrubRatio(Math.min(Math.max(scrubStartRef.current + g.dx / seekWidth, 0), 1));
    },
    onPanResponderRelease: (_e, g) => {
      const finalRatio = Math.min(Math.max(scrubStartRef.current + g.dx / Math.max(seekWidth, 1), 0), 1);
      setScrubRatio(null);
      if (durationSec > 0) {
        onSeek(finalRatio * durationSec);
      }
    },
    onPanResponderTerminate: () => setScrubRatio(null),
  });

  const tempoPan = useStablePanResponder({
    onStartShouldSetPanResponder: () => canControlTempo,
    onMoveShouldSetPanResponder: () => canControlTempo && tempoWidth > 0,
    onPanResponderGrant: (event) => {
      if (tempoWidth > 0) {
        const startRatio = Math.min(Math.max(event.nativeEvent.locationX / tempoWidth, 0), 1);
        tempoRatioRef.current = startRatio;
        onTempoChange(ratioToTempoRate(startRatio));
      }
    },
    onPanResponderMove: (_e, g) => {
      if (tempoWidth <= 0) {
        return;
      }
      onTempoChange(ratioToTempoRate(Math.min(Math.max(tempoRatioRef.current + g.dx / tempoWidth, 0), 1)));
    },
  });

  const backdrop = useMemo(() => buildNowPlayingBackdrop(songId), [songId]);
  const sheetPalette = useMemo(() => getThemePalette("dark"), []);
  // the small guide below the fold would only show what 音程 already shows, larger
  const showSmallGuide = hasMidiNotes && shownPanel !== "guide";
  const hasExtras = Boolean(
    showSmallGuide || canControlTempo || canControlTimbre || canControlOctave || showMelodySwitch,
  );
  // Fill the screen below the top bar; extra piano controls live below the fold.
  const mainHeight = Math.max(
    400,
    windowHeight - Math.max(insets.top - 4, 6) - TOP_BAR_HEIGHT - Math.max(insets.bottom, 12),
  );

  return (
    <>
      {/* ---------- collapsed: floating capsule above the tab bar ---------- */}
      {/* rises into place the first time a song is started */}
      <Appear rise={20}>
        <View {...miniPan.panHandlers}>
          <Material style={[styles.mini, { borderColor: palette.tabBorder }]} testID="mini-player">
            <Tappable
              testID="mini-player-expand-touch"
              accessibilityLabel={`再生中: ${title ?? "未選択"}。押すと歌詞を表示`}
              style={styles.miniMain}
              onPress={onExpand}
            >
              {songId ? (
                <SongArtwork songId={songId} size={40} />
              ) : (
                <View style={[styles.miniArtFallback, { backgroundColor: palette.surfaceStrong }]} />
              )}
              {/* the title fades in again whenever the song changes */}
              <Appear key={songId ?? "none"} style={styles.miniTexts} durationMs={220}>
                <Text numberOfLines={1} style={[styles.miniTitle, { color: palette.textPrimary }]}>
                  {title ?? "未選択"}
                </Text>
                {errorMessage ? (
                  <Text numberOfLines={1} style={[styles.miniSub, { color: palette.danger }]} testID="mini-player-error">
                    {errorMessage}
                  </Text>
                ) : noticeMessage ? (
                  <Text numberOfLines={1} style={[styles.miniSub, { color: palette.textSecondary }]} testID="mini-player-notice">
                    {noticeMessage}
                  </Text>
                ) : (
                  <Text numberOfLines={1} style={[styles.miniSub, { color: palette.textSecondary }]}>
                    {[sourceDisplay(sourceLabel), yearLabel].filter(Boolean).join(" · ")}
                  </Text>
                )}
              </Appear>
            </Tappable>
            <Tappable
              testID="mini-player-collapsed-lyrics"
              accessibilityLabel="歌詞を見る"
              feedback="scale"
              style={styles.miniButton}
              onPress={onExpand}
            >
              <IconifyIcon name="lyrics" size={22} color={palette.textPrimary} />
            </Tappable>
            <Tappable
              testID="mini-player-collapsed-play"
              accessibilityLabel={isPlaying ? "一時停止" : "再生"}
              feedback="scale"
              style={styles.miniButton}
              onPress={onPlayPause}
            >
              <PlayPauseIcon isPlaying={isPlaying} size={24} color={palette.textPrimary} />
            </Tappable>
            <Tappable
              testID="mini-player-collapsed-next"
              accessibilityLabel="次の曲"
              feedback="scale"
              style={styles.miniButton}
              onPress={onNext}
            >
              <IconifyIcon name="skipNext" size={24} color={palette.textPrimary} />
            </Tappable>
            <View pointerEvents="none" style={[styles.miniProgressTrack, { backgroundColor: palette.separator }]}>
              <View style={[styles.miniProgressFill, { backgroundColor: palette.accent, width: `${ratio * 100}%` }]} />
            </View>
          </Material>
        </View>
      </Appear>

      {/* ---------- expanded: Now Playing (song-colored, artwork first) ---------- */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => close()}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim, opacity: scrimOpacity }]}
        />
        <Animated.View
          testID="mini-player-sheet"
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: backdrop.bottom,
              paddingTop: Math.max(insets.top - 4, 6),
              transform: [{ translateY: sheetY }],
            },
          ]}
          onLayout={(event) => {
            sheetHeightRef.current = event.nativeEvent.layout.height;
          }}
        >
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop]}>
            <SvgXml xml={backdrop.xml} width="100%" height="100%" />
            <DriftingLights playing={isPlaying} width={windowWidth} height={windowHeight} tint={backdrop.glow} />
          </View>

          <View {...sheetPan.panHandlers}>
            <View testID="mini-player-drag-handle-touch" style={styles.grabberZone}>
              <View style={[styles.grabber, { backgroundColor: NP.faint }]} />
            </View>
            <View style={styles.sheetTopRow}>
              <Tappable
                testID="mini-player-collapse-touch"
                accessibilityLabel="小さくする"
                style={styles.roundButton}
                onPress={() => close()}
              >
                <IconifyIcon name="chevronDown" size={24} color={NP.text} />
              </Tappable>
              <View style={styles.topCenter}>
                <Text style={[styles.topEyebrow, { color: NP.sub }]}>{errorMessage ? "再生できません" : "再生中"}</Text>
                <Text
                  numberOfLines={errorMessage || noticeMessage ? 2 : 1}
                  style={[styles.topLabel, { color: NP.text }]}
                  testID={errorMessage ? "now-playing-error" : noticeMessage ? "now-playing-notice" : undefined}
                >
                  {errorMessage ??
                    noticeMessage ??
                    [sourceDisplay(sourceLabel) ? `${sourceDisplay(sourceLabel)}で再生` : "", yearLabel]
                      .filter(Boolean)
                      .join(" · ")}
                </Text>
              </View>
              {onMore ? (
                <Tappable
                  testID="mini-player-more"
                  accessibilityLabel="その他の操作"
                  style={styles.roundButton}
                  onPress={onMore}
                >
                  <IconifyIcon name="more" size={24} color={NP.text} />
                </Tappable>
              ) : (
                <View style={styles.roundButton} />
              )}
            </View>
          </View>

          <ScrollView
            testID="mini-player-expanded-scroll"
            style={styles.flex}
            contentContainerStyle={styles.sheetContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
          >
            <View style={{ height: mainHeight }}>
              {/* title, then the big area: lyrics (or the queue) */}
              <View style={styles.compactHeader}>
                <Tappable
                  testID="mini-player-compact-header"
                  accessibilityLabel={panel === "queue" ? "歌詞の表示に戻る" : `${title ?? ""}`}
                  disabled={panel !== "queue"}
                  style={styles.nowTexts}
                  onPress={() => setPanel(lastReadingPanel)}
                >
                  <Text numberOfLines={1} style={[styles.nowTitle, { color: NP.text }]}>
                    {title ?? ""}
                  </Text>
                  <Text numberOfLines={1} style={[styles.nowSub, { color: NP.sub }]}>
                    {creditsText && creditsText !== "-" ? creditsText : (yearLabel ?? "")}
                  </Text>
                </Tappable>
                {readingKinds.length > 1 ? (
                  <View
                    testID="mini-player-reading-switch"
                    style={[
                      styles.sourceTrack,
                      { backgroundColor: NP.chip, width: readingSegmentWidth * readingKinds.length + 6 },
                    ]}
                    accessibilityRole="tablist"
                  >
                    <SlidingThumb
                      x={readingKinds.indexOf(shownPanel === "queue" ? readingPanel : shownPanel) * readingSegmentWidth}
                      shown={panel !== "queue"}
                      width={readingSegmentWidth}
                      color={NP.text}
                      reduceMotion={reduceMotion}
                    />
                    {readingKinds.map((kind) => {
                      const selected = shownPanel === kind;
                      return (
                        <Tappable
                          key={kind}
                          testID={`mini-player-show-${kind}`}
                          accessibilityRole="tab"
                          accessibilityLabel={
                            kind === "guide" ? "歌詞と音の高さを表示" : `${READING_LABELS[kind]}を表示`
                          }
                          accessibilityState={{ selected }}
                          style={styles.sourceSegment}
                          onPress={() => showReading(kind)}
                        >
                          {readingKinds.length > 2 ? null : (
                            <IconifyIcon
                              name={READING_ICONS[kind]}
                              size={15}
                              color={selected ? backdrop.bottom : NP.text}
                            />
                          )}
                          <Text style={[styles.sourceLabel, { color: selected ? backdrop.bottom : NP.text }]}>
                            {READING_LABELS[kind]}
                          </Text>
                        </Tappable>
                      );
                    })}
                  </View>
                ) : null}
              </View>
              <View style={styles.panel}>
                {/* lyrics, score and the queue fade in as they replace each other */}
                <Appear
                  key={shownPanel}
                  style={styles.flex}
                  durationMs={220}
                >
                  {shownPanel === "guide" ? (
                    <LyricGuidePanel
                      notes={midiNotes ?? NO_NOTES}
                      harmony={midiHarmony}
                      noteNaming={noteNaming}
                      chordsEnabled={chordsEnabled}
                      onChordsEnabledChange={onChordsEnabledChange}
                      positionSec={positionSec}
                      subscribePosition={subscribeMidiPosition}
                      durationSec={durationSec}
                      lookAheadSec={midiGuideLookAheadSec}
                      lyricsFont={lyricsFont}
                    />
                  ) : shownPanel === "score" ? (
                    <ScoreView
                      key={songId}
                      pages={scorePages ?? []}
                      offlinePdfUri={scoreOfflinePdf}
                      testID="mini-player-score-panel"
                    />
                  ) : shownPanel !== "queue" ? (
                    <View testID="mini-player-lyrics-panel" style={styles.flex}>
                      {Platform.OS === "web" ? (
                        <ScrollView
                          style={styles.flex}
                          contentContainerStyle={styles.lyricsContent}
                          showsVerticalScrollIndicator={false}
                        >
                          {/* eslint-disable-next-line react/no-danger */}
                          <div dangerouslySetInnerHTML={{ __html: inlineLyricsHtml }} />
                        </ScrollView>
                      ) : (
                        <WebView
                          // sanitized lyrics only: no script runs and nothing can be opened from it
                          {...lyricsWebViewNavigationProps}
                          javaScriptEnabled={false}
                          source={{
                            html: `<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;padding:8px 4px 40px;background:transparent">${inlineLyricsHtml}</body>`,
                          }}
                          style={[styles.flex, { backgroundColor: "transparent" }]}
                          // Android: the lyrics sit inside the sheet's own ScrollView, which would
                          // otherwise take every vertical drag and scroll the whole sheet instead.
                          nestedScrollEnabled
                        />
                      )}
                    </View>
                  ) : (
                    <ScrollView
                      testID="mini-player-queue-panel"
                      style={styles.flex}
                      nestedScrollEnabled
                      showsVerticalScrollIndicator={false}
                    >
                      <Text style={[styles.queueHeading, { color: NP.text }]}>次に再生</Text>
                      <Text style={[styles.queueNote, { color: NP.sub }]}>
                        {shuffleEnabled
                          ? "シャッフル中：次の曲はこの中からランダムに選ばれます"
                          : effectiveLoopMode === "playlist"
                            ? "最後まで行くと、最初に戻って続けます"
                            : effectiveLoopMode === "track"
                              ? "いまの曲をくり返しています"
                              : "押した曲にすぐ切り替わります"}
                      </Text>
                      {queue.length === 0 ? (
                        <Text style={[styles.queueEmpty, { color: NP.sub }]}>このあとに再生する曲はありません</Text>
                      ) : (
                        queue.map(({ song, index }) => (
                          <Tappable
                            key={`${song.id}-${index}`}
                            testID={`mini-player-queue-${index}`}
                            accessibilityLabel={`${song.title}を再生`}
                            feedback="highlight"
                            highlightColor="rgba(255,255,255,0.12)"
                            style={styles.queueRow}
                            onPress={() => onPlayQueueIndex?.(index)}
                          >
                            <SongArtwork songId={song.id} size={44} />
                            <View style={styles.nowTexts}>
                              <Text numberOfLines={1} style={[styles.queueTitle, { color: NP.text }]}>
                                {song.title}
                              </Text>
                              <Text numberOfLines={1} style={[styles.nowSub, { color: NP.sub }]}>
                                {song.yearLabel ?? song.id.toUpperCase()}
                              </Text>
                            </View>
                          </Tappable>
                        ))
                      )}
                    </ScrollView>
                  )}
                </Appear>
              </View>

              {/* scrubber */}
              <View {...scrubPan.panHandlers}>
                <Pressable
                  testID="mini-player-seek-track"
                  accessibilityRole="adjustable"
                  accessibilityLabel="再生位置"
                  accessibilityValue={{ text: `${formatTime(positionSec)} / ${formatTime(durationSec)}` }}
                  style={[styles.seekTouch, !canSeek && styles.disabled]}
                  onPress={handleSeekPress}
                  onLayout={(event) => setSeekWidth(event.nativeEvent.layout.width)}
                >
                  {/* the bar swells under the finger while the position is dragged */}
                  <SeekTrack swollen={scrubRatio !== null} color={NP.track} reduceMotion={reduceMotion}>
                    <View
                      style={[
                        styles.seekFill,
                        { backgroundColor: scrubRatio !== null ? NP.text : NP.fill, width: `${shownRatio * 100}%` },
                      ]}
                    />
                  </SeekTrack>
                </Pressable>
              </View>
              <View style={styles.timeRow}>
                <Text style={[styles.time, { color: NP.sub }]}>{formatTime(shownRatio * durationSec)}</Text>
                <Text style={[styles.time, { color: NP.sub }]}>
                  -{formatTime(Math.max(durationSec - shownRatio * durationSec, 0))}
                </Text>
              </View>

              {/* transport */}
              <View style={styles.transport}>
                <Tappable
                  testID="mini-player-shuffle"
                  accessibilityLabel={shuffleEnabled ? "シャッフル: オン" : "シャッフル: オフ"}
                  accessibilityState={{ selected: shuffleEnabled }}
                  style={[styles.transportSmall, { backgroundColor: shuffleEnabled ? NP.chip : NP_CLEAR }]}
                  onPress={onToggleShuffle}
                >
                  <IconifyIcon name="shuffle" size={20} color={shuffleEnabled ? NP.text : NP.sub} />
                </Tappable>
                <Tappable
                  testID="mini-player-prev"
                  accessibilityLabel="前の曲"
                  feedback="scale"
                  style={styles.transportMid}
                  onPress={onPrev}
                >
                  <IconifyIcon name="skipPrev" size={34} color={NP.text} />
                </Tappable>
                <Tappable
                  testID="mini-player-play-pause"
                  accessibilityLabel={isPlaying ? "一時停止" : "再生"}
                  feedback="scale"
                  style={styles.transportMain}
                  onPress={onPlayPause}
                >
                  <PlayRipple isPlaying={isPlaying} color={NP.text} size={72} />
                  <View style={[styles.playDisc, { backgroundColor: NP.text }]}>
                    <PlayPauseIcon isPlaying={isPlaying} size={34} color={backdrop.bottom} />
                  </View>
                </Tappable>
                <Tappable
                  testID="mini-player-next"
                  accessibilityLabel="次の曲"
                  feedback="scale"
                  style={styles.transportMid}
                  onPress={onNext}
                >
                  <IconifyIcon name="skipNext" size={34} color={NP.text} />
                </Tappable>
                <Tappable
                  testID="mini-player-loop"
                  accessibilityLabel={
                    effectiveLoopMode === "track"
                      ? "リピート: 1曲"
                      : effectiveLoopMode === "playlist"
                        ? "リピート: すべて"
                        : "リピート: オフ"
                  }
                  accessibilityState={{ selected: effectiveLoopMode !== "off" }}
                  disabled={!canLoop}
                  style={[
                    styles.transportSmall,
                    { backgroundColor: effectiveLoopMode !== "off" ? NP.chip : NP_CLEAR },
                    !canLoop && styles.disabled,
                  ]}
                  onPress={() => {
                    if (onCycleLoopMode) {
                      onCycleLoopMode();
                      return;
                    }
                    onLoopToggle(!loopEnabled);
                  }}
                >
                  <IconifyIcon
                    name={effectiveLoopMode === "track" ? "loopOne" : "loop"}
                    size={20}
                    color={effectiveLoopMode !== "off" ? NP.text : NP.sub}
                  />
                </Tappable>
              </View>

              {/* bottom row: lyrics / vocal-piano / up next */}
              <View style={styles.bottomRow}>
                <PanelToggle
                  testID="mini-player-lyrics-size"
                  icon="zoomIn"
                  label={`文字 ${lyricsSize.label}`}
                  accessibilityLabel={`歌詞の文字の大きさ: ${lyricsSize.label}。押すと切り替え`}
                  active={false}
                  onPress={() => {
                    const next = (lyricsSizeIndex + 1) % LYRICS_SIZES.length;
                    lastLyricsSizeIndex = next;
                    setLyricsSizeIndex(next);
                    showReading("lyrics");
                  }}
                />
                <View style={[styles.sourceTrack, { backgroundColor: NP.chip }]} accessibilityRole="tablist">
                  <SlidingThumb
                    x={isPiano ? SOURCE_SEGMENT_WIDTH : 0}
                    shown
                    width={SOURCE_SEGMENT_WIDTH}
                    color={NP.text}
                    reduceMotion={reduceMotion}
                  />
                  {(["vocal", "piano"] as const).map((source) => {
                    const selected = source === "piano" ? isPiano : !isPiano;
                    // a song with only the transcribed melody still has no ピアノ of the score
                    const available = !availableSources || availableSources.includes(source);
                    const name = source === "vocal" ? "歌" : "ピアノ";
                    return (
                      <Tappable
                        key={source}
                        testID={`mini-player-source-${source}`}
                        accessibilityRole="tab"
                        accessibilityLabel={available ? `${name}で再生` : `この曲には${name}がありません`}
                        accessibilityState={{ selected, disabled: !available }}
                        disabled={!available}
                        style={[styles.sourceSegment, !available && styles.sourceUnavailable]}
                        onPress={() => onSelectSource(source)}
                      >
                        <IconifyIcon
                          name={source === "vocal" ? "sourceVocal" : "sourcePiano"}
                          size={15}
                          color={selected ? backdrop.bottom : NP.text}
                        />
                        <Text style={[styles.sourceLabel, { color: selected ? backdrop.bottom : NP.text }]}>
                          {source === "vocal" ? "歌" : "ピアノ"}
                        </Text>
                      </Tappable>
                    );
                  })}
                </View>
                <PanelToggle
                  testID="mini-player-queue-toggle"
                  icon="playlist"
                  label="次に再生"
                  active={panel === "queue"}
                  onPress={() => setPanel(panel === "queue" ? lastReadingPanel : "queue")}
                />
              </View>
              {hasExtras ? (
                <View style={styles.moreHint} pointerEvents="none">
                  <IconifyIcon name="chevronDown" size={14} color={NP.faint} />
                  <Text style={[styles.moreHintText, { color: NP.faint }]}>
                    下にスクロールで{showSmallGuide ? "音の高さガイド・" : ""}ピアノの設定
                  </Text>
                </View>
              ) : null}
            </View>

            {showMelodySwitch ? (
              <View style={[styles.settingsCard, { backgroundColor: NP.card }]} testID="mini-player-melody-card">
                <View style={styles.settingHeader}>
                  <Text style={[styles.settingLabel, { color: NP.text }]}>旋律</Text>
                  <View style={[styles.sourceTrack, { backgroundColor: NP.chip }]} accessibilityRole="tablist">
                    <SlidingThumb
                      x={isTranscribed ? SOURCE_SEGMENT_WIDTH : 0}
                      shown
                      width={SOURCE_SEGMENT_WIDTH}
                      color={NP.text}
                      reduceMotion={reduceMotion}
                    />
                    {(["score", "transcribed"] as const).map((melody) => {
                      const selected = melody === "transcribed" ? isTranscribed : !isTranscribed;
                      const scoreMissing = melody === "score" && !availableSources?.includes("piano");
                      return (
                        <Tappable
                          key={melody}
                          testID={`mini-player-melody-${melody}`}
                          accessibilityRole="tab"
                          accessibilityLabel={
                            melody === "score" ? "楽譜どおりの旋律で再生" : "歌から起こした旋律（耳コピ）で再生"
                          }
                          accessibilityState={{ selected, disabled: scoreMissing }}
                          disabled={scoreMissing}
                          style={[styles.sourceSegment, scoreMissing && styles.sourceUnavailable]}
                          onPress={() => onSelectSource(melody === "score" ? "piano" : "transcribed")}
                        >
                          <IconifyIcon
                            name={melody === "score" ? "score" : "musicNote"}
                            size={15}
                            color={selected ? backdrop.bottom : NP.text}
                          />
                          <Text style={[styles.sourceLabel, { color: selected ? backdrop.bottom : NP.text }]}>
                            {melody === "score" ? "楽譜" : "耳コピ"}
                          </Text>
                        </Tappable>
                      );
                    })}
                  </View>
                </View>
                <Text style={[styles.settingHint, { color: NP.sub }]} testID="mini-player-melody-note">
                  {isTranscribed
                    ? "楽譜と歌の録音から機械が自動で作った旋律です。歌われたとおりの調と速さで、まちがいを含みます。"
                    : "耳コピ: 楽譜と歌の録音から機械が作った旋律（まちがいを含みます）。"}
                  {isTranscribed && transcribedConfidence
                    ? `確かさ: ${CONFIDENCE_WORDS[transcribedConfidence]}`
                    : ""}
                </Text>
              </View>
            ) : null}

            {showSmallGuide && midiNotes ? (
              <View style={styles.block}>
                <MidiPitchGuide
                  notes={midiNotes}
                  positionSec={positionSec}
                  subscribePosition={subscribeMidiPosition}
                  durationSec={durationSec}
                  lookAheadSec={midiGuideLookAheadSec}
                  palette={sheetPalette}
                  resolvedTheme="dark"
                />
              </View>
            ) : null}

            {canControlTempo || canControlTimbre || canControlOctave ? (
              <View style={[styles.settingsCard, { backgroundColor: NP.card }]}>
                {canControlTempo ? (
                  <View style={styles.settingBlock}>
                    <View style={styles.settingHeader}>
                      <Text style={[styles.settingLabel, { color: NP.text }]}>テンポ</Text>
                      <Text style={[styles.settingValue, { color: NP.sub }]}>{tempoRate.toFixed(2)}倍</Text>
                    </View>
                    <View
                      accessibilityRole="adjustable"
                      accessibilityLabel={`テンポ ${MIN_TEMPO_RATE}倍から${MAX_TEMPO_RATE}倍`}
                      style={styles.sliderTouch}
                      onLayout={(event) => setTempoWidth(event.nativeEvent.layout.width)}
                      {...tempoPan.panHandlers}
                    >
                      <View pointerEvents="none" style={[styles.sliderTrack, { backgroundColor: NP.track }]}>
                        <View
                          style={[styles.sliderFill, { backgroundColor: NP.text, width: `${tempoRatio * 100}%` }]}
                        />
                      </View>
                      <View pointerEvents="none" style={[styles.sliderThumb, { left: `${tempoRatio * 100}%` }]} />
                    </View>
                    <View style={styles.optionRow}>
                      {TEMPO_OPTIONS.map((tempo) => (
                        <OptionPill
                          key={tempo}
                          label={`${tempo}x`}
                          selected={Math.abs(tempoRate - tempo) < 0.001}
                          onPress={() => onTempoChange(tempo)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {canControlTimbre ? (
                  <View style={styles.settingBlock}>
                    <Text style={[styles.settingLabel, { color: NP.text }]}>音色</Text>
                    <View style={styles.optionRow}>
                      {TIMBRE_OPTIONS.map((option) => (
                        <OptionPill
                          key={option.value}
                          label={option.label}
                          selected={timbre === option.value}
                          onPress={() => onTimbreChange(option.value)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {hasDrums && canControlDrums ? (
                  <View style={styles.settingBlock} testID="mini-player-drum-setting">
                    <Text style={[styles.settingLabel, { color: NP.text }]}>太鼓のパート</Text>
                    <Text style={[styles.settingHint, { color: NP.sub }]}>
                      この曲には太鼓のパート（とても低い音）があります
                    </Text>
                    <View style={styles.optionRow}>
                      {DRUM_MODES.map((mode) => (
                        <OptionPill
                          key={mode}
                          testID={`drum-option-${mode}`}
                          label={DRUM_MODE_LABELS[mode]}
                          selected={drumMode === mode}
                          onPress={() => onDrumModeChange?.(mode)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {midiHarmony?.accompaniment.length ? (
                  <View style={styles.settingBlock} testID="mini-player-chords-setting">
                    <Text style={[styles.settingLabel, { color: NP.text }]}>コードの伴奏</Text>
                    <Text style={[styles.settingHint, { color: NP.sub }]}>
                      旋律から推定したコードを、いっしょに鳴らします。年度の分かる曲は、作られた時代の旋律の特徴に合わせて選びます
                    </Text>
                    <View style={styles.optionRow}>
                      <OptionPill
                        testID="chords-option-off"
                        label="鳴らさない"
                        selected={!chordsEnabled}
                        onPress={() => onChordsEnabledChange?.(false)}
                      />
                      {CHORD_VOICES.map((voice) => (
                        <OptionPill
                          key={voice}
                          testID={`chords-option-${voice}`}
                          label={CHORD_VOICE_LABELS[voice]}
                          selected={chordsEnabled && chordVoice === voice}
                          onPress={() => {
                            onChordVoiceChange?.(voice);
                            onChordsEnabledChange?.(true);
                          }}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {onNoteNamingChange && midiNotes?.length ? (
                  <View style={styles.settingBlock} testID="mini-player-note-naming-setting">
                    <Text style={[styles.settingLabel, { color: NP.text }]}>音の名前</Text>
                    <Text style={[styles.settingHint, { color: NP.sub }]}>「音程」の画面で、音の下に出る名前です</Text>
                    <View style={styles.optionRow}>
                      {NOTE_NAMINGS.map((naming) => (
                        <OptionPill
                          key={naming}
                          testID={`note-naming-${naming}`}
                          label={NOTE_NAMING_LABELS[naming]}
                          selected={noteNaming === naming}
                          onPress={() => onNoteNamingChange(naming)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {canControlOctave ? (
                  <View style={styles.settingBlock}>
                    <View style={styles.settingHeader}>
                      <Text style={[styles.settingLabel, { color: NP.text }]}>オクターブ</Text>
                      <Text style={[styles.settingValue, { color: NP.sub }]}>
                        {octaveShift > 0 ? `+${octaveShift}` : octaveShift}
                      </Text>
                    </View>
                    <View style={styles.optionRow}>
                      {[-2, -1, 0, 1, 2].map((value) => (
                        <OptionPill
                          key={value}
                          testID={`octave-option-${value}`}
                          label={value > 0 ? `+${value}` : String(value)}
                          selected={octaveShift === value}
                          onPress={() => onOctaveShiftChange(value)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
            <View style={{ height: Math.max(insets.bottom, 16) + 16 }} />
          </ScrollView>
        </Animated.View>
      </Modal>
    </>
  );
}

function OptionPill({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const fill = useColorFade(selected, NP.chip, NP.text);
  return (
    <Tappable
      testID={testID}
      accessibilityState={{ selected }}
      feedback="scale"
      style={styles.optionTouch}
      onPress={onPress}
    >
      <Animated.View style={[styles.optionPill, { backgroundColor: fill }]}>
        <Text style={[styles.optionText, { color: selected ? "#1C1C1E" : NP.text }]}>{label}</Text>
      </Animated.View>
    </Tappable>
  );
}

function PanelToggle({
  testID,
  icon,
  label,
  active,
  onPress,
  accessibilityLabel,
}: {
  testID: string;
  icon: "zoomIn" | "playlist";
  label: string;
  active: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const fill = useColorFade(active, NP_CLEAR, NP.text);
  return (
    <Tappable
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? (active ? `${label}を閉じる` : `${label}を表示`)}
      accessibilityState={{ selected: active }}
      feedback="scale"
      style={styles.panelToggle}
      onPress={onPress}
    >
      <Animated.View style={[styles.panelToggleIcon, { backgroundColor: fill }]}>
        <IconifyIcon name={icon} size={20} color={active ? "#1C1C1E" : NP.text} />
      </Animated.View>
      <Text style={[styles.panelToggleLabel, { color: active ? NP.text : NP.sub }]}>{label}</Text>
    </Tappable>
  );
}

/** A fill that fades between two colors when `on` changes. */
function useColorFade(on: boolean, offColor: string, onColor: string) {
  const reduceMotion = useReduceMotion();
  const amount = useEasedValue(on ? 1 : 0, { durationMs: SWAP_MS, native: false, reduceMotion });
  return useMemo(() => between(amount, offColor, onColor), [amount, offColor, onColor]);
}

/** The white thumb of a two-way switch: it slides across to the chosen side. */
function SlidingThumb({
  x,
  shown,
  width,
  color,
  reduceMotion,
}: {
  x: number;
  shown: boolean;
  width: number;
  color: string;
  reduceMotion: boolean;
}) {
  const ease = { durationMs: SLIDE_MS, easing: EASE_IN_OUT, reduceMotion };
  const translateX = useEasedValue(x, ease);
  const opacity = useEasedValue(shown ? 1 : 0, ease);
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.pillThumb, { backgroundColor: color, opacity, transform: [{ translateX }], width }]}
    />
  );
}

/** The bar of the position slider: it swells under the finger while the position is dragged. */
function SeekTrack({
  swollen,
  color,
  reduceMotion,
  children,
}: {
  swollen: boolean;
  color: string;
  reduceMotion: boolean;
  children: ReactNode;
}) {
  // a change of size cannot be left to the device, so this one runs in JavaScript (it is short)
  const swell = useEasedValue(swollen ? 1 : 0, { durationMs: SWAP_MS, native: false, reduceMotion });
  const shape = useMemo(
    () => ({
      height: between(swell, SEEK_TRACK.height, SEEK_TRACK_ACTIVE.height),
      borderRadius: between(swell, SEEK_TRACK.borderRadius, SEEK_TRACK_ACTIVE.borderRadius),
    }),
    [swell],
  );
  return (
    <Animated.View pointerEvents="none" style={[styles.seekTrack, shape, { backgroundColor: color }]}>
      {children}
    </Animated.View>
  );
}

const SEEK_TRACK = { borderRadius: 4, height: 6 };
const SEEK_TRACK_ACTIVE = { borderRadius: 6, height: 12 };

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  pressedDim: {
    opacity: 0.6,
  },
  disabled: {
    opacity: 0.35,
  },
  // collapsed
  mini: {
    alignItems: "center",
    alignSelf: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    height: 60,
    maxWidth: 520,
    paddingLeft: 10,
    paddingRight: 4,
    width: "100%",
  },
  miniMain: {
    alignItems: "center",
    alignSelf: "stretch",
    flex: 1,
    flexDirection: "row",
    gap: 10,
  },
  miniArtFallback: {
    borderRadius: 8,
    height: 40,
    width: 40,
  },
  miniTexts: {
    flex: 1,
    minWidth: 0,
  },
  miniTitle: {
    ...type.subheadline,
    fontWeight: "600",
  },
  miniSub: {
    ...type.footnote,
  },
  miniButton: {
    alignItems: "center",
    height: MIN_TOUCH + 4,
    justifyContent: "center",
    width: MIN_TOUCH + 4,
  },
  miniProgressTrack: {
    bottom: 0,
    height: 2,
    left: 22,
    position: "absolute",
    right: 22,
  },
  miniProgressFill: {
    height: 2,
  },
  // expanded
  backdrop: {
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    overflow: "hidden",
  },
  topCenter: {
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  topEyebrow: {
    ...type.caption,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  topLabel: {
    ...type.footnote,
    fontWeight: "600",
  },
  panel: {
    flex: 1,
    minHeight: 120,
  },
  artStage: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  artShadow: {
    elevation: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.35,
    shadowRadius: 28,
  },
  compactHeader: {
    alignItems: "center",
    borderRadius: 12,
    flexDirection: "row",
    gap: 12,
    minHeight: 64,
    paddingVertical: 6,
  },
  compactTitle: {
    ...type.headline,
  },
  titleBlock: {
    gap: 2,
    marginTop: 18,
  },
  nowCredits: {
    ...type.callout,
  },
  queueHeading: {
    ...type.title3,
    marginTop: 10,
  },
  queueNote: {
    ...type.footnote,
    marginBottom: 6,
    marginTop: 2,
  },
  queueEmpty: {
    ...type.body,
    paddingVertical: 24,
    textAlign: "center",
  },
  queueRow: {
    alignItems: "center",
    borderRadius: 10,
    flexDirection: "row",
    gap: 12,
    minHeight: 56,
    paddingVertical: 6,
  },
  queueTitle: {
    ...type.body,
    fontWeight: "500",
  },
  playDisc: {
    alignItems: "center",
    borderRadius: 36,
    height: 72,
    justifyContent: "center",
    width: 72,
  },
  bottomRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  panelToggle: {
    alignItems: "center",
    gap: 2,
    minHeight: MIN_TOUCH,
    minWidth: 64,
  },
  panelToggleIcon: {
    alignItems: "center",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  panelToggleLabel: {
    ...type.caption,
    fontWeight: "600",
  },
  moreHint: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
    justifyContent: "center",
    marginTop: 8,
  },
  moreHintText: {
    ...type.caption,
  },
  sheet: {
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  grabberZone: {
    alignItems: "center",
    height: 22,
    justifyContent: "center",
  },
  grabber: {
    borderRadius: 3,
    height: 5,
    width: 40,
  },
  sheetTopRow: {
    alignItems: "center",
    flexDirection: "row",
    height: 52,
    paddingHorizontal: 8,
  },
  roundButton: {
    alignItems: "center",
    height: MIN_TOUCH,
    justifyContent: "center",
    width: MIN_TOUCH,
  },
  nowHeader: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 12,
    paddingRight: 8,
  },
  nowTexts: {
    flex: 1,
    minWidth: 0,
  },
  nowTitle: {
    ...type.title2,
  },
  nowSub: {
    ...type.footnote,
  },
  sheetContent: {
    paddingHorizontal: PAGE_INSET + 8,
  },
  lyricsContent: {
    paddingBottom: 40,
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  seekTouch: {
    height: 36,
    justifyContent: "center",
    marginTop: 4,
  },
  seekTrack: {
    ...SEEK_TRACK,
    overflow: "hidden",
  },
  seekFill: {
    height: "100%",
  },
  timeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  time: {
    ...type.caption,
    fontVariant: ["tabular-nums"],
    fontWeight: "500",
  },
  transport: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
    paddingHorizontal: 4,
  },
  transportSmall: {
    alignItems: "center",
    borderRadius: 22,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  transportMid: {
    alignItems: "center",
    height: 60,
    justifyContent: "center",
    width: 60,
  },
  transportMain: {
    alignItems: "center",
    height: 80,
    justifyContent: "center",
    width: 80,
  },
  sourceTrack: {
    borderRadius: 22,
    flexDirection: "row",
    padding: 3,
    width: 156,
  },
  pillThumb: {
    borderRadius: 19,
    height: 38,
    left: 3,
    position: "absolute",
    top: 3,
  },
  sourceSegment: {
    alignItems: "center",
    borderRadius: 19,
    flex: 1,
    flexDirection: "row",
    gap: 5,
    height: 38,
    justifyContent: "center",
  },
  sourceUnavailable: {
    opacity: 0.35,
  },
  sourceLabel: {
    ...type.subheadline,
    fontWeight: "600",
  },
  block: {
    marginTop: 14,
  },
  settingsCard: {
    borderRadius: 20,
    gap: 16,
    marginTop: 14,
    padding: 16,
  },
  settingBlock: {
    gap: 6,
  },
  settingHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  settingHint: {
    ...type.footnote,
  },
  settingLabel: {
    ...type.headline,
  },
  settingValue: {
    ...type.subheadline,
    fontVariant: ["tabular-nums"],
  },
  sliderTouch: {
    height: MIN_TOUCH,
    justifyContent: "center",
  },
  sliderTrack: {
    borderRadius: 3,
    height: 6,
    overflow: "hidden",
  },
  sliderFill: {
    height: "100%",
  },
  sliderThumb: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    elevation: 3,
    height: 28,
    marginLeft: -14,
    position: "absolute",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    top: 8,
    width: 28,
  },
  optionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  optionTouch: {
    justifyContent: "center",
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
  },
  optionPill: {
    alignItems: "center",
    borderRadius: 17,
    height: 34,
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  optionText: {
    ...type.subheadline,
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
  },
});

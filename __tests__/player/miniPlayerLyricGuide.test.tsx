import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { LYRIC_GUIDE_COLORS } from "../../src/ui/player/LyricGuidePanel";
import { MiniPlayer } from "../../src/ui/player/MiniPlayer";

jest.mock("react-native-webview", () => ({
  WebView: () => null,
}));

type Note = { noteNumber: number; startSec: number; endSec: number; lyric?: string; sung?: true };

function baseProps() {
  return {
    title: "都ぞ弥生",
    sourceLabel: "Piano",
    isPlaying: true,
    positionSec: 10,
    durationSec: 100,
    tempoRate: 1,
    timbre: "triangle" as const,
    octaveShift: 0,
    loopEnabled: false,
    canSeek: true,
    canLoop: true,
    canControlTempo: true,
    canControlTimbre: true,
    canControlOctave: true,
    midiNotes: undefined as Note[] | undefined,
    lyricsHtml: "<p>都ぞ弥生の雲紫に</p>",
    onSelectSource: jest.fn(),
    onExpand: jest.fn(),
    onCollapse: jest.fn(),
    onPlayPause: jest.fn(),
    onPrev: jest.fn(),
    onNext: jest.fn(),
    onSeek: jest.fn(),
    onTempoChange: jest.fn(),
    onTimbreChange: jest.fn(),
    onOctaveShiftChange: jest.fn(),
    onLoopToggle: jest.fn(),
  };
}

/** One sung note for every character, half a second each. */
function sing(words: string, startSec: number): Note[] {
  const notes: Note[] = [];
  let at = startSec;
  for (const char of Array.from(words)) {
    if ("、。".includes(char)) {
      notes[notes.length - 1].lyric += char;
      continue;
    }
    notes.push({ noteNumber: 60 + (notes.length % 5), startSec: at, endSec: at + 0.5, lyric: char, sung: true });
    at += 0.5;
  }
  return notes;
}

/** Two lines: 10-14 s and 15-18.5 s, over an accompaniment. */
function songWithWords(): Note[] {
  return [
    ...sing("みやこぞやよいの、", 10),
    ...sing("くもむらさきに。", 15),
    { noteNumber: 48, startSec: 10, endSec: 19 },
  ];
}

async function renderPlayer(ui: ReactElement) {
  return await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, right: 0, bottom: 34, left: 0 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );
}

function colorOf(testID: string) {
  return StyleSheet.flatten(screen.getByTestId(testID).props.style).color;
}

/** The choice is remembered while the app is open: put it back for the next test. */
async function backToLyrics() {
  await fireEvent.press(screen.getByTestId("mini-player-show-lyrics"));
}

describe("the 音程 panel of the player (words over the pitch bars)", () => {
  it("offers 音程 next to 歌詞 while a melody plays, and not for the singing", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    const view = await renderPlayer(<MiniPlayer {...props} isExpanded />);

    expect(screen.getByTestId("mini-player-show-guide")).toBeTruthy();
    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();
    await view.unmount();

    await renderPlayer(<MiniPlayer {...baseProps()} sourceLabel="Vocal" isExpanded />);
    expect(screen.queryByTestId("mini-player-show-guide")).toBeNull();
  });

  it("shows the line being sung, the next one, and how far the singing is", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    props.positionSec = 11.2;
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));

    expect(screen.getByTestId("mini-player-guide-panel")).toBeTruthy();
    expect(screen.queryByTestId("mini-player-lyrics-panel")).toBeNull();
    expect(screen.getByTestId("mini-player-guide-line")).toHaveTextContent("みやこぞやよいの、");
    expect(screen.getByTestId("mini-player-guide-next-line")).toHaveTextContent("くもむらさきに。");
    // み and や are sung, こ is being sung, the rest is ahead
    expect(colorOf("mini-player-guide-syllable-0")).toBe(LYRIC_GUIDE_COLORS.sung);
    expect(colorOf("mini-player-guide-syllable-1")).toBe(LYRIC_GUIDE_COLORS.sung);
    expect(colorOf("mini-player-guide-syllable-2")).toBe(LYRIC_GUIDE_COLORS.active);
    expect(colorOf("mini-player-guide-syllable-3")).toBe(LYRIC_GUIDE_COLORS.ahead);
    await backToLyrics();
  });

  it("follows the player at every frame: the words fill in, then the next line comes", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    // like the player: everything that follows the position hears every frame
    const listeners = new Set<(positionSec: number) => void>();
    const tell = (positionSec: number) => listeners.forEach((listener) => listener(positionSec));
    const subscribeMidiPosition = (listener: (positionSec: number) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
    await renderPlayer(<MiniPlayer {...props} isExpanded subscribeMidiPosition={subscribeMidiPosition} />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    expect(colorOf("mini-player-guide-syllable-1")).toBe(LYRIC_GUIDE_COLORS.ahead);

    await act(async () => {
      tell(12.7);
    });
    expect(colorOf("mini-player-guide-syllable-1")).toBe(LYRIC_GUIDE_COLORS.sung);
    expect(colorOf("mini-player-guide-syllable-5")).toBe(LYRIC_GUIDE_COLORS.active);

    await act(async () => {
      tell(15.2);
    });
    expect(screen.getByTestId("mini-player-guide-line")).toHaveTextContent("くもむらさきに。");
    expect(screen.queryByTestId("mini-player-guide-next-line")).toBeNull();
    await backToLyrics();
  });

  it("draws the sung line only, each bar with its syllable above it", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));

    // at 10 s the window reaches to 15 s: the eight notes of the first line, not the accompaniment
    expect(screen.getAllByTestId(/^mini-player-guide-bar-\d+$/)).toHaveLength(8);
    expect(screen.getByTestId("mini-player-guide-bar-word-0")).toHaveTextContent("み");
    expect(screen.getByTestId("mini-player-guide-bar-word-7")).toHaveTextContent("の");
    // the small guide further down would only show the same again
    expect(screen.queryByTestId("mini-player-midi-pitch-guide")).toBeNull();
    await backToLyrics();
    expect(screen.getByTestId("mini-player-midi-pitch-guide")).toBeTruthy();
  });

  it("shows the bars alone, and says so, for a melody without words", async () => {
    const props = baseProps();
    props.sourceLabel = "Transcribed";
    props.midiNotes = [
      { noteNumber: 60, startSec: 10, endSec: 11 },
      { noteNumber: 62, startSec: 11, endSec: 12 },
    ];
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));

    expect(screen.getByTestId("mini-player-guide-no-words")).toBeTruthy();
    expect(screen.queryByTestId("mini-player-guide-line")).toBeNull();
    expect(screen.getAllByTestId(/^mini-player-guide-bar-\d+$/)).toHaveLength(2);
    await backToLyrics();
  });

  it("opens again next time, and gives way to the lyrics while the singing plays", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    const view = await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    await view.unmount();

    const again = await renderPlayer(<MiniPlayer {...props} isExpanded />);
    expect(screen.getByTestId("mini-player-guide-panel")).toBeTruthy();

    // the recording has no notes to show
    await again.rerender(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, right: 0, bottom: 34, left: 0 },
        }}
      >
        <MiniPlayer {...props} sourceLabel="Vocal" midiNotes={undefined} isExpanded />
      </SafeAreaProvider>,
    );
    expect(screen.queryByTestId("mini-player-guide-panel")).toBeNull();
    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();
    await again.unmount();

    // and back to the piano: the panel is there again, even before the notes have arrived
    await renderPlayer(<MiniPlayer {...props} midiNotes={undefined} isExpanded />);
    expect(screen.getByTestId("mini-player-guide-panel")).toBeTruthy();
    await backToLyrics();
  });

  it("comes back after the singing even when the queue was opened in between", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    const frame = (ui: ReactElement) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, right: 0, bottom: 34, left: 0 },
        }}
      >
        {ui}
      </SafeAreaProvider>
    );
    const view = await render(frame(<MiniPlayer {...props} isExpanded />));
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));

    await view.rerender(frame(<MiniPlayer {...props} sourceLabel="Vocal" midiNotes={undefined} isExpanded />));
    await fireEvent.press(screen.getByTestId("mini-player-queue-toggle"));
    await fireEvent.press(screen.getByTestId("mini-player-queue-toggle"));
    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();

    await view.rerender(frame(<MiniPlayer {...props} isExpanded />));
    expect(screen.getByTestId("mini-player-guide-panel")).toBeTruthy();
    expect(screen.getByTestId("mini-player-show-guide").props.accessibilityState).toEqual({ selected: true });
    await backToLyrics();
  });

  it("does not let the device's text size push the line off its one line", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));

    // the size is worked out to fit the width; scaled up by the system it would be cut off
    expect(screen.getByTestId("mini-player-guide-line").props.allowFontScaling).toBe(false);
    expect(screen.getByTestId("mini-player-guide-next-line").props.allowFontScaling).toBe(false);
    expect(screen.getByTestId("mini-player-guide-bar-word-0").props.allowFontScaling).toBe(false);
    await backToLyrics();
  });

  it("draws two notes of the same pitch that start together without mixing them up", async () => {
    const props = baseProps();
    props.midiNotes = [
      { noteNumber: 60, startSec: 10, endSec: 11 },
      { noteNumber: 60, startSec: 10, endSec: 12 },
    ];
    const errors = jest.spyOn(console, "error").mockImplementation(() => {});
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));

    expect(screen.getAllByTestId(/^mini-player-guide-bar-\d+$/)).toHaveLength(2);
    expect(errors.mock.calls.filter((call) => String(call[0]).includes("same key"))).toEqual([]);
    errors.mockRestore();
    await backToLyrics();
  });

  it("keeps all three choices when the song has a score", async () => {
    const props = baseProps();
    props.midiNotes = songWithWords();
    await renderPlayer(
      <MiniPlayer {...props} songId="m45" isExpanded scorePages={["https://example.com/score/img/m45-1.png"]} />,
    );

    expect(screen.getByTestId("mini-player-show-lyrics")).toBeTruthy();
    expect(screen.getByTestId("mini-player-show-score")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    expect(screen.getByTestId("mini-player-guide-panel")).toBeTruthy();
    expect(screen.getByTestId("mini-player-show-guide").props.accessibilityState).toEqual({ selected: true });
    await backToLyrics();
  });

  /** The lane is measured before names and chords are written in it. */
  async function layLane(height: number) {
    await fireEvent(screen.getByTestId("mini-player-guide-lane"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 342, height } },
    });
  }

  it("writes the names of the notes and the chords, and says that the chords are a guess", async () => {
    const props = {
      ...baseProps(),
      midiNotes: songWithWords(),
      positionSec: 11.2,
      midiHarmony: {
        fifths: 2,
        estimated: true,
        chords: [
          { name: "D", startSec: 10, endSec: 12 },
          { name: "F♯m", startSec: 12, endSec: 19 },
        ],
        accompaniment: [{ noteNumber: 50, velocity: 50, startBeat: 20, endBeat: 24, startSec: 10, endSec: 12 }],
        strummed: [],
      },
    };
    const view = await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    await layLane(360);

    // み こ ぞ are C4, C♯4 …: the second note is a C sharp in D major
    expect(screen.getByTestId("mini-player-guide-bar-name-1")).toHaveTextContent("ド♯");
    expect(screen.getByTestId("mini-player-guide-chord-0")).toHaveTextContent("D");
    expect(colorOf("mini-player-guide-chord-0")).toBe(LYRIC_GUIDE_COLORS.active);
    expect(screen.getByTestId("mini-player-guide-chord-1")).toHaveTextContent("F♯m");
    expect(colorOf("mini-player-guide-chord-1")).not.toBe(LYRIC_GUIDE_COLORS.active);
    expect(screen.getByTestId("mini-player-guide-chord-source")).toHaveTextContent("コードは推定");

    // a low screen keeps the bars and the words only
    await layLane(70);
    expect(screen.queryByTestId("mini-player-guide-chords")).toBeNull();
    expect(screen.queryByTestId("mini-player-guide-chord-source")).toBeNull();
    expect(screen.queryByTestId("mini-player-guide-bar-name-1")).toBeNull();
    expect(screen.getByTestId("mini-player-guide-bar-1")).toBeTruthy();
    await backToLyrics();
    await view.unmount();
  });

  it("turns the sound of the estimated chords on and off, in the panel and in the settings", async () => {
    const onChordsEnabledChange = jest.fn();
    const onChordVoiceChange = jest.fn();
    const props = {
      ...baseProps(),
      midiNotes: songWithWords(),
      positionSec: 11.2,
      onChordsEnabledChange,
      onChordVoiceChange,
      midiHarmony: {
        fifths: 0,
        estimated: true,
        chords: [{ name: "C", startSec: 10, endSec: 19 }],
        accompaniment: [{ noteNumber: 48, velocity: 50, startBeat: 20, endBeat: 38, startSec: 10, endSec: 19 }],
        strummed: [],
      },
    };
    const view = await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    await layLane(360);

    expect(screen.getByTestId("mini-player-guide-chord-source")).toHaveTextContent("コードを鳴らす（推定）");
    await fireEvent.press(screen.getByTestId("mini-player-guide-play-chords"));
    expect(onChordsEnabledChange).toHaveBeenLastCalledWith(true);
    await fireEvent.press(screen.getByTestId("chords-option-off"));
    expect(onChordsEnabledChange).toHaveBeenLastCalledWith(false);
    // one tap chooses the instrument of the chords (and lets them sound)
    await fireEvent.press(screen.getByTestId("chords-option-guitar"));
    expect(onChordVoiceChange).toHaveBeenLastCalledWith("guitar");
    await backToLyrics();
    await view.unmount();

    // the score has its own chords, which sound anyway: nothing to turn on
    const written = { ...props.midiHarmony, estimated: false, accompaniment: [], strummed: [] };
    await renderPlayer(<MiniPlayer {...props} midiHarmony={written} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    await layLane(360);
    expect(screen.getByTestId("mini-player-guide-chord-source")).toHaveTextContent("コードは楽譜どおり");
    expect(screen.queryByTestId("mini-player-guide-play-chords")).toBeNull();
    expect(screen.queryByTestId("mini-player-chords-setting")).toBeNull();
    await backToLyrics();
  });

  it("writes the names of the notes the way that was chosen, and offers the choice", async () => {
    const onNoteNamingChange = jest.fn();
    const props = {
      ...baseProps(),
      midiNotes: songWithWords(),
      positionSec: 11.2,
      noteNaming: "iroha" as const,
      onNoteNamingChange,
      midiHarmony: { fifths: 2, estimated: true, chords: [{ name: "D", startSec: 10, endSec: 19 }], accompaniment: [], strummed: [] },
    };
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    await layLane(360);
    expect(screen.getByTestId("mini-player-guide-bar-name-1")).toHaveTextContent("嬰ハ");
    // the chords keep their usual names
    expect(screen.getByTestId("mini-player-guide-chord-0")).toHaveTextContent("D");
    await fireEvent.press(screen.getByTestId("note-naming-letter"));
    expect(onNoteNamingChange).toHaveBeenLastCalledWith("letter");
    await backToLyrics();
  });

  it("names the notes of a melody made from a recording, without chords", async () => {
    const props = {
      ...baseProps(),
      midiNotes: [{ noteNumber: 69, startSec: 10, endSec: 11 }],
      midiHarmony: { fifths: 0, estimated: false, chords: [], accompaniment: [], strummed: [] },
    };
    await renderPlayer(<MiniPlayer {...props} isExpanded />);
    await fireEvent.press(screen.getByTestId("mini-player-show-guide"));
    await layLane(360);

    expect(screen.getByTestId("mini-player-guide-bar-name-0")).toHaveTextContent("ラ");
    expect(screen.queryByTestId("mini-player-guide-chords")).toBeNull();
    await backToLyrics();
  });
});

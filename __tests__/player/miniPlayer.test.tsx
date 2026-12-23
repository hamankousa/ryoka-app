import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { MiniPlayer, resolveSheetDragOffset, shouldDismissSheetGesture } from "../../src/ui/player/MiniPlayer";

jest.mock("react-native-webview", () => ({
  WebView: () => null,
}));

function baseProps() {
  return {
    title: "都ぞ弥生",
    sourceLabel: "Vocal",
    isPlaying: false,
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
    midiNotes: undefined as Array<{ noteNumber: number; startSec: number; endSec: number }> | undefined,
    yearLabel: "明治四十五年寮歌",
    creditsText: "横山芳介君 作歌 / 赤木顕次君 作曲",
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
    onToggleShuffle: jest.fn(),
    shuffleEnabled: false,
  };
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

describe("MiniPlayer", () => {
  it("resolves drag offset by vertical first and falls back to weighted horizontal", async () => {
    expect(resolveSheetDragOffset(80, 0)).toBe(80);
    expect(resolveSheetDragOffset(-10, 90)).toBeCloseTo(30.6, 1);
    expect(resolveSheetDragOffset(-10, -50)).toBe(0);
  });

  it("dismisses the sheet from where a flick would land, not where the finger let go", async () => {
    // dragged past half of the sheet
    expect(
      shouldDismissSheetGesture({ translationY: 400, velocityY: 0, translationX: 0, velocityX: 0, extent: 700 }),
    ).toBe(true);
    // short but fast flick down (1.2 px/ms) is projected past half way
    expect(
      shouldDismissSheetGesture({ translationY: 60, velocityY: 1.2, translationX: 0, velocityX: 0, extent: 700 }),
    ).toBe(true);
    // edge swipe to the right still closes
    expect(
      shouldDismissSheetGesture({ translationY: 0, velocityY: 0, translationX: 120, velocityX: 0.2, extent: 700 }),
    ).toBe(true);
    // small, slow movement springs back
    expect(
      shouldDismissSheetGesture({ translationY: 20, velocityY: 0.3, translationX: 20, velocityX: 0.2, extent: 700 }),
    ).toBe(false);
    // long drag followed by an upward flick cancels
    expect(
      shouldDismissSheetGesture({ translationY: 300, velocityY: -1.5, translationX: 0, velocityX: 0, extent: 700 }),
    ).toBe(false);
  });

  it("calls onExpand when collapsed area is tapped", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded={false} />);

    await fireEvent.press(screen.getByTestId("mini-player-expand-touch"));
    expect(props.onExpand).toHaveBeenCalledTimes(1);
  });

  it("calls onCollapse from expanded modal once the sheet has moved away", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    await fireEvent.press(screen.getByTestId("mini-player-collapse-touch"));
    await waitFor(() => expect(props.onCollapse).toHaveBeenCalledTimes(1));
  });

  it("renders scroll container in expanded modal", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} songId="m45" isExpanded />);

    expect(screen.getByTestId("mini-player-expanded-scroll")).toBeTruthy();
    expect(screen.getByTestId("mini-player-drag-handle-touch")).toBeTruthy();
    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();
    expect(screen.getByTestId("mini-player-queue-toggle")).toBeTruthy();
  });

  it("shows the lyrics straight away, without cover art, and changes their size", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} songId="m45" isExpanded />);

    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();
    expect(screen.queryByTestId("mini-player-artwork")).toBeNull();
    expect(screen.getByText("文字 中")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("mini-player-lyrics-size"));
    expect(screen.getByText("文字 大")).toBeTruthy();
  });

  it("opens the lyrics from the collapsed player's lyrics button", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded={false} />);

    await fireEvent.press(screen.getByTestId("mini-player-collapsed-lyrics"));
    expect(props.onExpand).toHaveBeenCalledTimes(1);
  });

  it("switches between lyrics and the score with one tap, and remembers the choice", async () => {
    const props = baseProps();
    const view = await renderPlayer(
      <MiniPlayer {...props} songId="m45" isExpanded scorePages={["https://example.com/score/img/m45-1.png"]} />,
    );

    await fireEvent.press(screen.getByTestId("mini-player-show-score"));
    expect(screen.getByTestId("mini-player-score-panel")).toBeTruthy();
    expect(screen.queryByTestId("mini-player-lyrics-panel")).toBeNull();
    expect(screen.getByText("100%")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("score-zoom-in"));
    expect(screen.getByText("150%")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("score-zoom-reset"));
    expect(screen.getByText("100%")).toBeTruthy();

    // the queue closes back to the score, and the score opens again next time
    await fireEvent.press(screen.getByTestId("mini-player-queue-toggle"));
    await fireEvent.press(screen.getByTestId("mini-player-queue-toggle"));
    expect(screen.getByTestId("mini-player-score-panel")).toBeTruthy();
    await view.unmount();
    await renderPlayer(
      <MiniPlayer {...props} songId="m45" isExpanded scorePages={["https://example.com/score/img/m45-1.png"]} />,
    );
    expect(screen.getByTestId("mini-player-score-panel")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("mini-player-show-lyrics"));
    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();
  });

  it("hides the lyrics/score switch when the song has no score", async () => {
    await renderPlayer(<MiniPlayer {...baseProps()} songId="m45" isExpanded />);
    expect(screen.queryByTestId("mini-player-reading-switch")).toBeNull();
  });

  it("shows what plays next and jumps to a queued song", async () => {
    const props = baseProps();
    const onPlayQueueIndex = jest.fn();
    await renderPlayer(
      <MiniPlayer
        {...props}
        songId="m45"
        isExpanded
        queue={[
          { song: { id: "t2", title: "時潮の歌", yearLabel: "大正二年寮歌" }, index: 3 },
          { song: { id: "s5", title: "瓔珞みがく", yearLabel: "昭和五年寮歌" }, index: 4 },
        ]}
        onPlayQueueIndex={onPlayQueueIndex}
      />,
    );

    await fireEvent.press(screen.getByTestId("mini-player-queue-toggle"));
    expect(screen.getByTestId("mini-player-queue-panel")).toBeTruthy();
    expect(screen.getByText("瓔珞みがく")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("mini-player-queue-4"));
    expect(onPlayQueueIndex).toHaveBeenCalledWith(4);

    await fireEvent.press(screen.getByTestId("mini-player-queue-toggle"));
    expect(screen.getByTestId("mini-player-lyrics-panel")).toBeTruthy();
  });

  it("opens the song menu from the Now Playing screen", async () => {
    const props = baseProps();
    const onMore = jest.fn();
    await renderPlayer(<MiniPlayer {...props} isExpanded onMore={onMore} />);

    await fireEvent.press(screen.getByTestId("mini-player-more"));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("keeps top safe-area padding on expanded sheet", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    const style = StyleSheet.flatten(screen.getByTestId("mini-player-sheet").props.style);
    expect(style.paddingTop).toBe(40);
  });

  it("switches source from expanded controls", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    await fireEvent.press(screen.getByTestId("mini-player-source-piano"));
    expect(props.onSelectSource).toHaveBeenCalledWith("piano");
  });

  it("greys out a source the song does not have", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded availableSources={["vocal"]} />);

    expect(screen.getByLabelText("この曲にはピアノがありません")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("mini-player-source-piano"));
    expect(props.onSelectSource).not.toHaveBeenCalled();
  });

  it("changes octave from expanded controls", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    await fireEvent.press(screen.getByTestId("octave-option-1"));
    expect(props.onOctaveShiftChange).toHaveBeenCalledWith(1);
  });

  it("plays and pauses from the collapsed player", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded={false} />);

    await fireEvent.press(screen.getByTestId("mini-player-collapsed-play"));
    expect(props.onPlayPause).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("mini-player-collapsed-next"));
    expect(props.onNext).toHaveBeenCalledTimes(1);
  });

  it("seeks by tapping the expanded scrubber", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    const track = screen.getByTestId("mini-player-seek-track");
    await fireEvent(track, "layout", { nativeEvent: { layout: { width: 200 } } });
    await fireEvent.press(track, { nativeEvent: { locationX: 50 } });

    expect(props.onSeek).toHaveBeenCalledWith(25);
  });

  it("does not seek when touch event has no locationX", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    const track = screen.getByTestId("mini-player-seek-track");
    await fireEvent(track, "layout", { nativeEvent: { layout: { width: 200 } } });
    // testing-library fills in a default press position, so remove it explicitly
    await fireEvent.press(track, { nativeEvent: { locationX: undefined } });

    expect(props.onSeek).not.toHaveBeenCalled();
  });

  it("gives every transport control at least a 44pt touch target", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    for (const id of [
      "mini-player-shuffle",
      "mini-player-prev",
      "mini-player-play-pause",
      "mini-player-next",
      "mini-player-loop",
    ]) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style);
      expect(style.width).toBeGreaterThanOrEqual(44);
      expect(style.height).toBeGreaterThanOrEqual(44);
    }
  });

  it("toggles shuffle from expanded controls", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    await fireEvent.press(screen.getByTestId("mini-player-shuffle"));
    expect(props.onToggleShuffle).toHaveBeenCalledTimes(1);
  });

  it("renders midi pitch guide when midi notes are passed", async () => {
    const props = baseProps();
    props.midiNotes = [
      { noteNumber: 60, startSec: 9.2, endSec: 10.8 },
      { noteNumber: 64, startSec: 10.1, endSec: 11.4 },
    ];
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    expect(screen.getByTestId("mini-player-midi-pitch-guide")).toBeTruthy();
    expect(screen.getByTestId("mini-player-midi-pitch-bar-0")).toBeTruthy();
  });

  it("moves the pitch guide with every frame of the player, without new props", async () => {
    const props = baseProps();
    props.midiNotes = [{ noteNumber: 60, startSec: 12, endSec: 13 }];
    let tell: (positionSec: number) => void = () => {};
    const subscribeMidiPosition = jest.fn((listener: (positionSec: number) => void) => {
      tell = listener;
      return () => {};
    });
    await renderPlayer(<MiniPlayer {...props} isExpanded subscribeMidiPosition={subscribeMidiPosition} />);
    const barLeft = () => StyleSheet.flatten(screen.getByTestId("mini-player-midi-pitch-bar-0").props.style).left;
    // at 10 s the window is 9-15 s: the note at 12 s is halfway in
    expect(barLeft()).toBe("50%");

    await act(async () => {
      tell(11.5);
    });

    expect(subscribeMidiPosition).toHaveBeenCalled();
    // at 11.5 s the window is 10.5-16.5 s
    expect(barLeft()).toBe("25%");
  });

  it("shows a notice about what plays (not an error) in place of the source line", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded={false} noticeMessage="この端末ではピアノを再生できないため、歌を流しています。" />);

    expect(screen.getByTestId("mini-player-notice")).toHaveTextContent("この端末ではピアノを再生できないため、歌を流しています。");
    expect(screen.queryByTestId("mini-player-error")).toBeNull();
  });

  it("does not render midi pitch guide without midi notes", async () => {
    const props = baseProps();
    await renderPlayer(<MiniPlayer {...props} isExpanded />);

    expect(screen.queryByTestId("mini-player-midi-pitch-guide")).toBeNull();
  });

  it("offers the drum sound choice only for songs with a drum part", async () => {
    const props = baseProps();
    const onDrumModeChange = jest.fn();
    const { rerender } = await renderPlayer(<MiniPlayer {...props} isExpanded canControlDrums hasDrums={false} />);
    expect(screen.queryByTestId("mini-player-drum-setting")).toBeNull();

    await rerender(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, right: 0, bottom: 34, left: 0 },
        }}
      >
        <MiniPlayer
          {...props}
          isExpanded
          canControlDrums
          hasDrums
          drumMode="taiko"
          onDrumModeChange={onDrumModeChange}
        />
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId("drum-option-off"));
    expect(onDrumModeChange).toHaveBeenCalledWith("off");
  });
  describe("the melody transcribed from the vocal recording (耳コピ)", () => {
    const all = ["vocal", "piano", "transcribed"] as const;

    it("offers 楽譜 / 耳コピ below the fold while the piano plays, for songs that have it", async () => {
      const props = baseProps();
      await renderPlayer(<MiniPlayer {...props} sourceLabel="Piano" isExpanded availableSources={[...all]} />);

      expect(screen.getByTestId("mini-player-melody-score").props.accessibilityState).toEqual(
        expect.objectContaining({ selected: true }),
      );
      await fireEvent.press(screen.getByTestId("mini-player-melody-transcribed"));
      expect(props.onSelectSource).toHaveBeenCalledWith("transcribed");
    });

    it("says what it is and how sure it is while it plays, and goes back to the score's piano", async () => {
      const props = baseProps();
      await renderPlayer(
        <MiniPlayer
          {...props}
          sourceLabel="Transcribed"
          isExpanded
          availableSources={[...all]}
          transcribedConfidence="low"
        />,
      );

      expect(screen.getByText("耳コピで再生 · 明治四十五年寮歌")).toBeTruthy();
      expect(screen.getByTestId("mini-player-melody-note").props.children.join("")).toContain("まちがいを含みます");
      expect(screen.getByTestId("mini-player-melody-note").props.children.join("")).toContain("低");
      // it is the piano's sound: the 歌｜ピアノ switch stays on ピアノ
      expect(screen.getByTestId("mini-player-source-piano").props.accessibilityState).toEqual(
        expect.objectContaining({ selected: true }),
      );
      await fireEvent.press(screen.getByTestId("mini-player-melody-score"));
      expect(props.onSelectSource).toHaveBeenCalledWith("piano");
    });

    it("is not offered for songs without it, nor while the vocal plays", async () => {
      const props = baseProps();
      const { rerender } = await renderPlayer(
        <MiniPlayer {...props} sourceLabel="Piano" isExpanded availableSources={["vocal", "piano"]} />,
      );
      expect(screen.queryByTestId("mini-player-melody-transcribed")).toBeNull();

      await rerender(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 44, right: 0, bottom: 34, left: 0 },
          }}
        >
          <MiniPlayer {...props} sourceLabel="Vocal" isExpanded availableSources={[...all]} />
        </SafeAreaProvider>,
      );
      expect(screen.queryByTestId("mini-player-melody-transcribed")).toBeNull();
    });
  });
});

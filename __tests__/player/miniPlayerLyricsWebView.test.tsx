import { render } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { MiniPlayer } from "../../src/ui/player/MiniPlayer";

const mockWebViewProps: Array<Record<string, unknown>> = [];
jest.mock("react-native-webview", () => ({
  WebView: (props: Record<string, unknown>) => {
    mockWebViewProps.push(props);
    return null;
  },
}));

const noop = () => {};

describe("MiniPlayer lyrics WebView", () => {
  it("shows sanitized lyrics with scripts off, and lets nothing be opened from them", async () => {
    mockWebViewProps.length = 0;
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, right: 0, bottom: 34, left: 0 },
        }}
      >
        <MiniPlayer
          songId="m45"
          title="都ぞ弥生"
          sourceLabel="Vocal"
          isPlaying={false}
          positionSec={10}
          durationSec={100}
          tempoRate={1}
          timbre="triangle"
          octaveShift={0}
          loopEnabled={false}
          canSeek
          canLoop
          canControlTempo
          canControlTimbre
          canControlOctave
          shuffleEnabled={false}
          isExpanded
          lyricsHtml={`<p class="lyric-line">都ぞ弥生<img src=x onerror="alert(1)"><svg onload="alert(1)"></svg></p>`}
          onSelectSource={noop}
          onExpand={noop}
          onCollapse={noop}
          onPlayPause={noop}
          onPrev={noop}
          onNext={noop}
          onSeek={noop}
          onTempoChange={noop}
          onTimbreChange={noop}
          onOctaveShiftChange={noop}
          onLoopToggle={noop}
          onToggleShuffle={noop}
        />
      </SafeAreaProvider>,
    );

    const lyricsView = mockWebViewProps.find((props) =>
      String((props.source as { html?: string } | undefined)?.html ?? "").includes("都ぞ弥生"),
    );
    expect(lyricsView).toBeDefined();
    const html = String((lyricsView!.source as { html: string }).html);
    expect(html).not.toMatch(/onerror|onload|<img|<svg/i);
    expect(lyricsView!.javaScriptEnabled).toBe(false);
    const allow = lyricsView!.onShouldStartLoadWithRequest as (request: { url: string }) => boolean;
    expect(allow({ url: "about:blank" })).toBe(true);
    expect(allow({ url: "https://evil.example/" })).toBe(false);
  });
});

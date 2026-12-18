import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ReactNode } from "react";

let mockSongId = "m45";
jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  useLocalSearchParams: () => ({ songId: mockSongId }),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true }),
}));

const mockWebViewProps: Array<Record<string, unknown>> = [];
jest.mock("react-native-webview", () => ({
  WebView: (props: Record<string, unknown>) => {
    mockWebViewProps.push(props);
    return null;
  },
}));

const mockReadFile = jest.fn(async (path: string): Promise<string> =>
  path.includes("m45") ? `<p class="lyric-line">都ぞ弥生の雲紫に</p>` : `<p class="lyric-line">別の曲の歌詞</p>`,
);
jest.mock("expo-file-system/legacy", () => ({
  readAsStringAsync: (path: string) => mockReadFile(path),
}));

jest.mock("../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    resolvedTheme: "light",
    palette: {
      screenBackground: "#FFFFFF",
      surfaceBackground: "#FFFFFF",
      surfaceStrong: "#F1F5F9",
      border: "#E2E8F0",
      textPrimary: "#0F172A",
      textSecondary: "#64748B",
      accent: "#2563EB",
      tabBackground: "#FFFFFF",
      tabBorder: "#E2E8F0",
      tabActive: "#2563EB",
      tabInactive: "#64748B",
      danger: "#DC2626",
    },
  }),
}));

jest.mock("../src/features/player/globalPlayer", () => ({
  playSongWithQueue: jest.fn(async () => {}),
  getGlobalPlayerState: () => ({ currentSong: null }),
  subscribeGlobalPlayer: () => () => {},
}));

const makeSong = (id: string, title: string) => ({
  id,
  title,
  updatedAt: "2026-02-17T00:00:00Z",
  audio: { vocalMp3Url: `https://example.com/${id}.mp3`, pianoMp3Url: `https://example.com/${id}.midi`, defaultSource: "vocal" },
  lyrics: { htmlUrl: `https://example.com/lyrics/${id}.html` },
  score: { pdfUrl: `https://example.com/score/${id}.pdf` },
});

jest.mock("../src/features/songs/loadSongs", () => ({
  loadSongs: jest.fn(async () => ({ version: "1", songs: [makeSong("m45", "都ぞ弥生"), makeSong("s10", "別の曲")] })),
}));

const entryFor = (id: string) => ({
  songId: id,
  updatedAt: "2026-02-17T00:00:00Z",
  downloadedAt: "2026-02-17T00:00:00Z",
  files: {
    vocalAudioPath: `file:///offline/audio/vocal/${id}.mp3`,
    pianoAudioPath: `file:///offline/audio/piano/${id}.midi`,
    lyricsPath: `file:///offline/lyrics/${id}.html`,
    scorePath: `file:///offline/score/${id}.pdf`,
  },
});

jest.mock("../src/features/download/downloadService", () => ({
  downloadService: {
    getOfflineEntry: jest.fn(async (id: string) => entryFor(id)),
    getSnapshot: jest.fn(() => ({ activeCount: 0, jobs: [] })),
    subscribe: jest.fn(() => () => {}),
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const lastWebView = () => mockWebViewProps[mockWebViewProps.length - 1];

beforeEach(() => {
  mockSongId = "m45";
  mockWebViewProps.length = 0;
});

describe("opening another song on the lyrics screen", () => {
  it("shows loading, not the previous song, until the new lyrics are read", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    const view = await render(<LyricsScreen />);
    await waitFor(() => expect(String((lastWebView().source as { html: string }).html)).toContain("都ぞ弥生の雲紫に"));

    const next = deferred<ReturnType<typeof entryFor>>();
    downloadService.getOfflineEntry.mockImplementationOnce(() => next.promise);
    mockSongId = "s10";
    const before = mockWebViewProps.length;
    await view.rerender(<LyricsScreen />);

    // from the very first frame of the new song: no WebView with the old lyrics, no old title
    const shownSince = mockWebViewProps.slice(before).map((props) => String((props.source as { html: string }).html));
    expect(shownSince.some((html) => html.includes("都ぞ弥生"))).toBe(false);
    expect(screen.queryByText("都ぞ弥生")).toBeNull();
    expect(screen.getAllByText("歌詞を読み込み中...").length).toBeGreaterThan(0);

    await act(async () => next.resolve(entryFor("s10")));
    await waitFor(() => expect(String((lastWebView().source as { html: string }).html)).toContain("別の曲の歌詞"));
  });

  it("hands the WebView only sanitized lyrics, on a page that cannot go anywhere", async () => {
    mockReadFile.mockResolvedValueOnce(
      `<html><head><script>alert(1)</script></head><body><p class="lyric-line" onclick="alert(1)">都ぞ弥生<img src=x onerror=alert(1)><a href="javascript:alert(1)">リンク</a></p></body></html>`,
    );
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    await render(<LyricsScreen />);
    await waitFor(() => expect(String((lastWebView().source as { html: string }).html)).toContain("都ぞ弥生"));

    const props = lastWebView();
    const source = props.source as { html: string; baseUrl?: string };
    expect(source.baseUrl).toBeUndefined();
    expect(source.html).toContain(`<p class="lyric-line">都ぞ弥生リンク</p>`);
    expect(source.html).not.toMatch(/<script|onerror|onclick|<img|<a\b|javascript:/i);
    // styled from the start, with the same CSS the reader injects later
    expect(source.html).toContain('<style id="ryoka-reader-style">');
    expect(source.html).toContain("line-height: 1.8");

    const allow = props.onShouldStartLoadWithRequest as (request: { url: string }) => boolean;
    expect(allow({ url: "about:blank" })).toBe(true);
    expect(allow({ url: "https://evil.example/" })).toBe(false);
    expect(allow({ url: "javascript:alert(1)" })).toBe(false);
    expect(allow({ url: "intent://evil#Intent;end" })).toBe(false);
    expect(allow({ url: "about:blankx" })).toBe(false);
    expect(props.setSupportMultipleWindows).toBe(false);
  });
});

describe("opening another song on the score screen", () => {
  it("never shows the previous song's score, nor the new song with the previous song's saved file", async () => {
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    const view = await render(<ScoreScreen />);
    await waitFor(() => expect(String((lastWebView().source as { uri: string }).uri)).toContain("m45.pdf"));

    const next = deferred<ReturnType<typeof entryFor>>();
    downloadService.getOfflineEntry.mockImplementationOnce(() => next.promise);
    mockSongId = "s10";
    const before = mockWebViewProps.length;
    await view.rerender(<ScoreScreen />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockWebViewProps.slice(before)).toHaveLength(0);
    expect(screen.getByText("楽譜を読み込み中...")).toBeTruthy();

    await act(async () => next.resolve(entryFor("s10")));
    await waitFor(() => expect(String((lastWebView().source as { uri: string }).uri)).toContain("s10.pdf"));
    const uris = mockWebViewProps.slice(before).map((props) => String((props.source as { uri: string }).uri));
    expect(uris.every((uri) => uri.includes("s10"))).toBe(true);
  });

  it("shows the score from online when the download record cannot be read", async () => {
    const { downloadService } = require("../src/features/download/downloadService");
    downloadService.getOfflineEntry.mockImplementationOnce(async () => {
      throw new Error("storage broken");
    });
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    await render(<ScoreScreen />);
    await waitFor(() => expect(mockWebViewProps.length).toBeGreaterThan(0));
    expect(String((lastWebView().source as { uri: string }).uri)).toContain("example.com");
  });
});

describe("reader CSS on the native lyrics page", () => {
  it("keeps the content site's look for the parts the reader CSS leaves alone, now that its own style is gone", async () => {
    mockReadFile.mockResolvedValueOnce(
      `<html><head><style>.song-credits dt { font-weight: 700; }</style></head><body><dl class="song-credits"><div class="credit-item"><dt>作歌</dt><dd>横山芳介君</dd></div></dl><p class="lyric-line">都ぞ弥生</p></body></html>`,
    );
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    await render(<LyricsScreen />);
    await waitFor(() => expect(String((lastWebView().source as { html: string }).html)).toContain("都ぞ弥生"));
    const html = (lastWebView().source as { html: string }).html;

    // the site's own <style> is not in the page; the app's reader style carries its rules instead
    expect(html.match(/<style\b/g)).toHaveLength(1);
    expect(html).toContain("<dt>作歌</dt>");
    expect(html).toContain(".song-credits dt { font-weight: 700; }");
    expect(html).toContain(".song-credits dd { overflow-wrap: anywhere; }");
    expect(html).toContain(".song-credits { align-items: start; }");
    expect(html).toContain(".verse-label { letter-spacing: 0.03em; }");
  });

  it("applies a new size to the page's own style and to one added before the page loaded", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    await render(<LyricsScreen />);
    await waitFor(() => expect(String((lastWebView().source as { html: string }).html)).toContain("都ぞ弥生"));
    const html = (lastWebView().source as { html: string }).html;
    expect(html).toContain("font-size: 19px");

    await fireEvent.press(screen.getByTestId("lyrics-font-larger"));
    const injection = String(lastWebView().injectedJavaScript);
    expect(injection).toContain("font-size: 21px");

    // the page's own style element plus one the before-load script added: both must change
    type FakeStyle = { id: string; textContent: string };
    const styles: FakeStyle[] = [
      { id: "ryoka-reader-style", textContent: "body { font-size: 19px }" },
      { id: "ryoka-reader-style", textContent: "body { font-size: 19px }" },
    ];
    const fakeDocument = {
      querySelectorAll: (selector: string) => (selector === 'style[id="ryoka-reader-style"]' ? styles : []),
      createElement: () => ({ id: "", textContent: "" }),
      head: { appendChild: (style: FakeStyle) => styles.push(style) },
      documentElement: { appendChild: (style: FakeStyle) => styles.push(style) },
    };
    new Function("document", injection)(fakeDocument);

    expect(styles).toHaveLength(2);
    for (const style of styles) {
      expect(style.textContent).toContain("font-size: 21px");
      expect(style.textContent).not.toContain("font-size: 19px");
    }

    // a page without one gets it added
    styles.length = 0;
    new Function("document", injection)(fakeDocument);
    expect(styles).toHaveLength(1);
    expect(styles[0]).toMatchObject({ id: "ryoka-reader-style" });
    expect(styles[0].textContent).toContain("font-size: 21px");
  });
});

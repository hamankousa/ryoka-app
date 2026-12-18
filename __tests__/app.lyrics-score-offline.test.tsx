import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ReactNode } from "react";

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  useLocalSearchParams: () => ({ songId: "m45" }),
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: () => true,
  }),
}));

const mockWebViewProps: Array<Record<string, unknown>> = [];

const mockReadFile = jest.fn(async (_path: string) => "<p class=\"lyric-line\">都ぞ弥生の雲紫に</p>");
jest.mock("expo-file-system/legacy", () => ({
  readAsStringAsync: (path: string) => mockReadFile(path),
}));

jest.mock("react-native-webview", () => ({
  WebView: (props: Record<string, unknown>) => {
    mockWebViewProps.push(props);
    return null;
  },
}));

jest.mock("../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    resolvedTheme: "dark",
    palette: {
      screenBackground: "#0B1220",
      surfaceBackground: "#111827",
      surfaceStrong: "#1F2937",
      border: "#334155",
      textPrimary: "#E2E8F0",
      textSecondary: "#94A3B8",
      accent: "#38BDF8",
      tabBackground: "#0F172A",
      tabBorder: "#334155",
      tabActive: "#38BDF8",
      tabInactive: "#64748B",
      danger: "#F87171",
    },
  }),
}));

const mockPlaySongWithQueue = jest.fn(async () => {});
let mockCurrentSongId: string | null = null;
let mockCanPlayHere = true;
jest.mock("../src/features/player/globalPlayer", () => ({
  canPlayOnThisDevice: () => mockCanPlayHere,
  playSongWithQueue: (...args: unknown[]) => mockPlaySongWithQueue(...(args as [])),
  getGlobalPlayerState: () => ({ currentSong: mockCurrentSongId ? { id: mockCurrentSongId } : null }),
  subscribeGlobalPlayer: () => () => {},
}));

jest.mock("../src/features/songs/loadSongs", () => ({
  loadSongs: jest.fn(async () => ({
    version: "1",
    songs: [
      {
        id: "m45",
        title: "都ぞ弥生",
        updatedAt: "2026-02-17T00:00:00Z",
        audio: {
          vocalMp3Url: "https://example.com/vocal.mp3",
          pianoMp3Url: "https://example.com/piano.midi",
          defaultSource: "vocal",
        },
        lyrics: { htmlUrl: "https://example.com/lyrics.html" },
        score: { pdfUrl: "https://example.com/score.pdf" },
      },
    ],
  })),
}));

jest.mock("../src/features/download/downloadService", () => ({
  downloadService: {
    getUsableOfflineFiles: jest.fn(async () => ({
      songId: "m45",
      vocalAudioPath: "file:///offline/audio/vocal/m45.mp3",
      pianoAudioPath: "file:///offline/audio/piano/m45.midi",
      lyricsPath: "file:///offline/lyrics/m45.html",
      scorePath: "file:///offline/score/m45.pdf",
    })),
    getSnapshot: jest.fn(() => ({ activeCount: 0, jobs: [] })),
    subscribe: jest.fn(() => () => {}),
    getJobBySongId: jest.fn(() => null),
    listOfflineEntries: jest.fn(async () => []),
    listDownloadMetas: jest.fn(async () => []),
    getSongDownloadMeta: jest.fn(async () => null),
    downloadSong: jest.fn(async () => "m45-1"),
    retrySongDownload: jest.fn(async () => "m45-2"),
    cancelSongDownload: jest.fn(),
    deleteSong: jest.fn(async () => {}),
  },
}));

describe("lyrics/score offline source", () => {
  it("loads offline entry for lyrics/score screens", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");

    await render(<LyricsScreen />);
    await render(<ScoreScreen />);

    await waitFor(() => {
      expect(downloadService.getUsableOfflineFiles).toHaveBeenCalledWith("m45");
    });
  });

  it("styles offline lyrics for reading: large text, readable furigana, adjustable size", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    mockWebViewProps.length = 0;
    await render(<LyricsScreen />);

    await screen.findByTestId("lyrics-font-larger");
    const last = () => mockWebViewProps[mockWebViewProps.length - 1];
    // the saved file is read and handed over as text: Android's WebView will not open it itself
    expect(mockReadFile).toHaveBeenCalledWith("file:///offline/lyrics/m45.html");
    expect((last().source as { html: string }).html).toContain("都ぞ弥生の雲紫に");
    const css = String(last().injectedJavaScript);
    expect(css).toContain("font-size: 19px");
    expect(css).toContain("rt { font-size: 0.6em");
    expect(css).toContain("line-height: 1.8");

    await fireEvent.press(screen.getByTestId("lyrics-font-larger"));
    expect(String(last().injectedJavaScript)).toContain("font-size: 21px");
  });

  it("starts the song from its lyrics page, as 歌 or ピアノ", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    mockCurrentSongId = null;
    mockPlaySongWithQueue.mockClear();
    await render(<LyricsScreen />);

    await fireEvent.press(await screen.findByTestId("lyrics-play-piano"));
    expect(mockPlaySongWithQueue).toHaveBeenCalledWith(
      [expect.objectContaining({ id: "m45" })],
      expect.objectContaining({ id: "m45" }),
      "piano",
      false
    );
  });

  it("shows no play buttons for a song this device cannot play (a piano-only song on iPhone)", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    mockCurrentSongId = null;
    mockCanPlayHere = false;
    loadSongs.mockResolvedValueOnce({
      version: "1",
      songs: [
        {
          id: "m45",
          title: "都ぞ弥生",
          updatedAt: "2026-02-17T00:00:00Z",
          audio: { pianoMp3Url: "https://example.com/piano.midi", defaultSource: "piano" },
          lyrics: { htmlUrl: "https://example.com/lyrics.html" },
          score: {},
        },
      ],
    });
    try {
      await render(<LyricsScreen />);
      await screen.findByTestId("lyrics-font-larger");
      expect(screen.queryByTestId("lyrics-play-bar")).toBeNull();
    } finally {
      mockCanPlayHere = true;
    }
  });

  it("tells why when the song from its lyrics page cannot start", async () => {
    const { Alert } = require("react-native");
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    mockCurrentSongId = null;
    mockPlaySongWithQueue.mockImplementationOnce(async () => {
      throw new Error("この曲はピアノの音源しかなく、この端末ではピアノを再生できないため再生できません。");
    });
    try {
      await render(<LyricsScreen />);
      await fireEvent.press(await screen.findByTestId("lyrics-play-piano"));
      await waitFor(() => {
        expect(alert).toHaveBeenCalledWith("再生できません", expect.stringContaining("ピアノを再生できない"));
      });
    } finally {
      alert.mockRestore();
    }
  });

  it("hides the play buttons when this song is already in the player", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    mockCurrentSongId = "m45";
    await render(<LyricsScreen />);

    await screen.findByTestId("lyrics-font-larger");
    expect(screen.queryByTestId("lyrics-play-bar")).toBeNull();
    mockCurrentSongId = null;
  });

  it("shows floating zoom controls for an offline score", async () => {
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    await render(<ScoreScreen />);

    await screen.findByText("100%");
    await fireEvent.press(screen.getByTestId("score-zoom-in"));
    expect(screen.getByText("125%")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("score-zoom-reset"));
    expect(screen.getByText("100%")).toBeTruthy();
  });

  it("explains in Japanese, with a retry, when offline lyrics were never downloaded", async () => {
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    downloadService.getUsableOfflineFiles.mockResolvedValue(null);
    const fetchMock = jest.fn(async () => {
      throw new TypeError("Network request failed");
    });
    const originalFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      await render(<LyricsScreen />);
      expect((await screen.findByTestId("lyrics-error")).props.children).toMatch(/電波がないため/);
      const calls = fetchMock.mock.calls.length;
      await fireEvent.press(screen.getByTestId("lyrics-retry"));
      await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(calls));
    } finally {
      global.fetch = originalFetch;
      downloadService.getUsableOfflineFiles.mockReset();
    }
  });

  it("draws a downloaded score from its saved page images on a phone", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    const { downloadService } = require("../src/features/download/downloadService");
    loadSongs.mockResolvedValueOnce({
      version: "1",
      songs: [
        {
          id: "m45",
          title: "都ぞ弥生",
          updatedAt: "2026-02-17T00:00:00Z",
          audio: { vocalMp3Url: "https://example.com/vocal.mp3", pianoMp3Url: "https://example.com/piano.midi", defaultSource: "vocal" },
          lyrics: { htmlUrl: "https://example.com/lyrics.html" },
          score: { pdfUrl: "https://example.com/score.pdf", imageUrls: ["https://example.com/score/m45-1.png"] },
        },
      ],
    });
    downloadService.getUsableOfflineFiles.mockResolvedValueOnce({
      songId: "m45",
      vocalAudioPath: "file:///offline/audio/vocal/m45.mp3",
      pianoAudioPath: "file:///offline/audio/piano/m45.midi",
      lyricsPath: "file:///offline/lyrics/m45.html",
      scorePath: "file:///offline/score/m45.pdf",
      scoreImagePaths: ["file:///offline/score/m45-p1.png"],
    });
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    await render(<ScoreScreen />);

    const viewer = await screen.findByTestId("score-pages");
    await fireEvent(viewer, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 640 } } });
    const page = await screen.findByTestId("score-pages-page-1");
    expect(page.props.source).toEqual({ uri: "file:///offline/score/m45-p1.png" });
  });

  it("says there is no score for a song without one", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    loadSongs.mockResolvedValueOnce({
      version: "1",
      songs: [
        {
          id: "m45",
          title: "都ぞ弥生",
          updatedAt: "2026-02-17T00:00:00Z",
          audio: { defaultSource: "vocal" },
          lyrics: { htmlUrl: "https://example.com/lyrics.html" },
          score: {},
        },
      ],
    });
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    await render(<ScoreScreen />);

    expect(await screen.findByText("この曲の楽譜はありません。")).toBeTruthy();
  });

  it("opens an online score PDF itself on the iPhone, not through another viewer service", async () => {
    const { downloadService } = require("../src/features/download/downloadService");
    downloadService.getUsableOfflineFiles.mockResolvedValueOnce(null);
    mockWebViewProps.length = 0;
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    await render(<ScoreScreen />);

    await waitFor(() => expect(mockWebViewProps.length).toBeGreaterThan(0));
    const uri = String((mockWebViewProps[mockWebViewProps.length - 1].source as { uri: string }).uri);
    expect(uri.startsWith("https://example.com/score.pdf")).toBe(true);
    expect(uri).not.toContain("google");
  });

  it("offers only the sources the song has on its lyrics page", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    const LyricsScreen = require("../app/(tabs)/lyrics/[songId]").default;
    const songWith = (audio: Record<string, unknown>) => ({
      version: "1",
      songs: [
        {
          id: "m45",
          title: "都ぞ弥生",
          updatedAt: "2026-02-17T00:00:00Z",
          audio,
          lyrics: { htmlUrl: "https://example.com/lyrics.html" },
          score: {},
        },
      ],
    });
    mockCurrentSongId = null;
    const { downloadService } = require("../src/features/download/downloadService");
    downloadService.getUsableOfflineFiles.mockResolvedValue({
      songId: "m45",
      vocalAudioPath: "file:///offline/audio/vocal/m45.mp3",
      pianoAudioPath: "file:///offline/audio/piano/m45.midi",
      lyricsPath: "file:///offline/lyrics/m45.html",
      scorePath: "file:///offline/score/m45.pdf",
    });

    loadSongs.mockResolvedValueOnce(songWith({ pianoMp3Url: "https://example.com/piano.midi", defaultSource: "piano" }));
    const first = await render(<LyricsScreen />);
    expect(await screen.findByTestId("lyrics-play-piano")).toBeTruthy();
    expect(screen.queryByTestId("lyrics-play-vocal")).toBeNull();
    await first.unmount();

    loadSongs.mockResolvedValueOnce(songWith({ defaultSource: "vocal" }));
    await render(<LyricsScreen />);
    await screen.findByTestId("lyrics-font-larger");
    expect(screen.queryByTestId("lyrics-play-bar")).toBeNull();
  });

  it("shows the online score pages when the saved page images are gone from the phone", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    const { downloadService } = require("../src/features/download/downloadService");
    loadSongs.mockResolvedValueOnce({
      version: "1",
      songs: [
        {
          id: "m45",
          title: "都ぞ弥生",
          updatedAt: "2026-02-17T00:00:00Z",
          audio: { vocalMp3Url: "https://example.com/vocal.mp3", pianoMp3Url: "https://example.com/piano.midi", defaultSource: "vocal" },
          lyrics: { htmlUrl: "https://example.com/lyrics.html" },
          score: { pdfUrl: "https://example.com/score.pdf", imageUrls: ["https://example.com/score/m45-1.png"] },
        },
      ],
    });
    // saved once, but a page image is missing now: no saved page list is given
    downloadService.getUsableOfflineFiles.mockResolvedValueOnce({ songId: "m45", lyricsPath: "file:///offline/lyrics/m45.html" });
    const ScoreScreen = require("../app/(tabs)/score/[songId]").default;
    await render(<ScoreScreen />);

    const viewer = await screen.findByTestId("score-pages");
    await fireEvent(viewer, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 640 } } });
    const page = await screen.findByTestId("score-pages-page-1");
    expect(page.props.source).toEqual({ uri: "https://example.com/score/m45-1.png" });
  });
});


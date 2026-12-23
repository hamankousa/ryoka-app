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

jest.mock("../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    palette: {
      screenBackground: "#F8FAFC",
      surfaceBackground: "#FFFFFF",
      surfaceStrong: "#EEF2FF",
      border: "#CBD5E1",
      textPrimary: "#0F172A",
      textSecondary: "#64748B",
      accent: "#2563EB",
      tabBackground: "#FFFFFF",
      tabBorder: "#CBD5E1",
      tabActive: "#0284C7",
      tabInactive: "#64748B",
      danger: "#B91C1C",
    },
  }),
}));

jest.mock("../src/features/player/globalPlayer", () => ({
  playSongWithQueue: jest.fn(async () => {}),
}));

jest.mock("../src/features/playlists/playlistRepository", () => ({
  playlistRepository: {
    listPlaylists: jest.fn(async () => [{ id: "p1", name: "お気に入り", items: [] }]),
    addSongToPlaylist: jest.fn(async () => {}),
    createPlaylist: jest.fn(async () => ({ id: "p2", name: "新しいプレイリスト", items: [] })),
  },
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
    getSnapshot: jest.fn(() => ({ activeCount: 0, jobs: [] })),
    subscribe: jest.fn(() => () => {}),
    getJobBySongId: jest.fn(() => null),
    listOfflineEntries: jest.fn(async () => []),
    listDownloadMetas: jest.fn(async () => []),
    getOfflineEntry: jest.fn(async () => null),
    getSongDownloadMeta: jest.fn(async () => ({
      songId: "m45",
      jobId: "m45-1",
      status: "failed",
      progress: 30,
      attempts: 1,
      updatedAt: "2026-02-17T00:00:00Z",
    })),
    downloadSong: jest.fn(async () => "m45-1"),
    retrySongDownload: jest.fn(async () => "m45-2"),
    cancelSongDownload: jest.fn(),
    deleteSong: jest.fn(async () => {}),
  },
}));

describe("SongDetailScreen", () => {
  it("shows retry action for failed download meta", async () => {
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    await render(<SongDetailScreen />);

    await waitFor(() => {
      expect(screen.getByText("都ぞ弥生")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("再試行"));
    expect(downloadService.retrySongDownload).toHaveBeenCalledTimes(1);
  });

  it("plays the song as vocal or piano from the header buttons", async () => {
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    const { playSongWithQueue } = require("../src/features/player/globalPlayer");
    await render(<SongDetailScreen />);

    await screen.findByText("都ぞ弥生");

    await fireEvent.press(screen.getByTestId("song-detail-play-vocal"));
    await fireEvent.press(screen.getByTestId("song-detail-play-piano"));
    await waitFor(() => {
      expect(playSongWithQueue).toHaveBeenCalledTimes(2);
    });
    expect(playSongWithQueue.mock.calls[0][1].id).toBe("m45");
    expect(playSongWithQueue.mock.calls[0][2]).toBe("vocal");
    expect(playSongWithQueue.mock.calls[1][2]).toBe("piano");
  });

  it("opens the playlist picker directly from the add-to-playlist row", async () => {
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    await render(<SongDetailScreen />);

    await screen.findByText("都ぞ弥生");
    await fireEvent.press(screen.getByTestId("song-detail-add-to-playlist"));

    expect(await screen.findByTestId("playlist-add-target-p1")).toBeTruthy();
  });

  it("shows which parts the song lacks and does not offer them", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    const { playSongWithQueue } = require("../src/features/player/globalPlayer");
    playSongWithQueue.mockClear();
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
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    await render(<SongDetailScreen />);

    await screen.findByText("都ぞ弥生");
    expect(screen.getByTestId("song-detail-missing-audio").props.children).toBe("この曲には歌の音源がありません。");
    expect(screen.getByLabelText("歌はありません")).toBeTruthy();
    expect(screen.getByText("ありません")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("song-detail-play-vocal"));
    expect(playSongWithQueue).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("song-detail-play-piano"));
    await waitFor(() => expect(playSongWithQueue).toHaveBeenCalledTimes(1));
  });

  it("offers 耳コピで再生 for a song that has the transcribed melody, and not for others", async () => {
    const { loadSongs } = require("../src/features/songs/loadSongs");
    const { playSongWithQueue } = require("../src/features/player/globalPlayer");
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;

    const first = await render(<SongDetailScreen />);
    await screen.findByText("都ぞ弥生");
    expect(screen.queryByTestId("song-detail-play-transcribed")).toBeNull();
    await first.unmount();

    playSongWithQueue.mockClear();
    loadSongs.mockResolvedValueOnce({
      version: "1",
      songs: [
        {
          id: "m45",
          title: "都ぞ弥生",
          updatedAt: "2026-02-17T00:00:00Z",
          audio: {
            vocalMp3Url: "https://example.com/vocal.mp3",
            pianoMp3Url: "https://example.com/piano.midi",
            transcribedMidiUrl: "https://example.com/transcribed.midi",
            defaultSource: "vocal",
          },
          lyrics: { htmlUrl: "https://example.com/lyrics.html" },
          score: {},
        },
      ],
    });
    await render(<SongDetailScreen />);
    await screen.findByText("都ぞ弥生");

    await fireEvent.press(await screen.findByTestId("song-detail-play-transcribed"));
    await waitFor(() => expect(playSongWithQueue).toHaveBeenCalledTimes(1));
    expect(playSongWithQueue.mock.calls[0][2]).toBe("transcribed");
  });

  it("asks before deleting the saved song, in Japanese", async () => {
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    downloadService.getOfflineEntry.mockResolvedValueOnce({
      songId: "m45",
      updatedAt: "2026-02-17T00:00:00Z",
      downloadedAt: "2026-02-17T00:00:00Z",
      files: { vocalAudioPath: "v", pianoAudioPath: "p", lyricsPath: "l", scorePath: "s" },
    });
    downloadService.getSongDownloadMeta.mockResolvedValueOnce(null);
    downloadService.deleteSong.mockClear();
    await render(<SongDetailScreen />);

    await fireEvent.press(await screen.findByTestId("song-detail-delete"));
    expect(downloadService.deleteSong).not.toHaveBeenCalled();
    expect(screen.getByText("ダウンロードを削除しますか？")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("song-detail-delete-confirm"));
    await waitFor(() => expect(downloadService.deleteSong).toHaveBeenCalledWith("m45"));
  });

  it("does nothing on a second tap while the download is being started", async () => {
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    let release!: () => void;
    downloadService.retrySongDownload.mockClear();
    downloadService.retrySongDownload.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = () => resolve("m45-2")))
    );
    await render(<SongDetailScreen />);

    const retry = await screen.findByTestId("song-detail-retry");
    await fireEvent.press(retry);
    await fireEvent.press(screen.getByTestId("song-detail-retry"));
    expect(downloadService.retrySongDownload).toHaveBeenCalledTimes(1);
    release();
  });

  it("shows why the download could not start", async () => {
    const SongDetailScreen = require("../app/(tabs)/song/[songId]").default;
    const { downloadService } = require("../src/features/download/downloadService");
    downloadService.retrySongDownload.mockRejectedValueOnce(new Error("この曲は保存できません（曲の ID が正しくありません）。"));
    await render(<SongDetailScreen />);

    await fireEvent.press(await screen.findByTestId("song-detail-retry"));
    expect(await screen.findByText("この曲は保存できません（曲の ID が正しくありません）。")).toBeTruthy();
  });
});


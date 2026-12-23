import { fireEvent, render, screen } from "@testing-library/react-native";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

jest.mock("../../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    palette: {
      screenBackground: "#F2F2F7",
      surfaceBackground: "#FFFFFF",
      surfaceStrong: "#EEE",
      border: "#C6C6C8",
      separator: "#C6C6C8",
      textPrimary: "#000",
      textSecondary: "#666",
      textTertiary: "#999",
      accent: "#007AFF",
      danger: "#FF3B30",
      scrim: "rgba(0,0,0,0.4)",
      pressedBackground: "#DDD",
    },
  }),
}));

jest.mock("../../src/features/playlists/playlistRepository", () => ({
  playlistRepository: { listPlaylists: jest.fn(async () => []) },
}));

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: { deleteSong: jest.fn(async () => {}) },
}));

jest.mock("react-native/Libraries/Utilities/Platform", () => {
  const platform = jest.requireActual("react-native/Libraries/Utilities/Platform");
  return { ...platform, OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default };
});

import { downloadService } from "../../src/features/download/downloadService";
import { SongActionSheet } from "../../src/ui/songs/SongActionSheet";

const song = {
  id: "m45",
  title: "都ぞ弥生",
  updatedAt: "2026-02-17T00:00:00Z",
  audio: { vocalMp3Url: "v.mp3", pianoMp3Url: "p.mid", defaultSource: "vocal" as const },
  lyrics: { htmlUrl: "l.html" },
  score: { pdfUrl: "s.pdf" },
};

describe("SongActionSheet", () => {
  it("asks before deleting a downloaded song", async () => {
    await render(
      <SongActionSheet
        song={song}
        onClose={jest.fn()}
        onPlay={jest.fn()}
        downloadState={{ badge: "保存済み", canDownload: false, canRetry: false, canCancel: false, canDelete: true }}
      />
    );

    await fireEvent.press(screen.getByTestId("song-action-delete-download"));
    expect(downloadService.deleteSong).not.toHaveBeenCalled();
    expect(screen.getByText("ダウンロードを削除しますか？")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("song-action-delete-download-confirm"));
    expect(downloadService.deleteSong).toHaveBeenCalledWith("m45");
  });

  it("greys out what the song does not have and says so", async () => {
    const onPlay = jest.fn();
    const pianoOnly = {
      ...song,
      id: "r03",
      audio: { pianoMp3Url: "p.mid", defaultSource: "piano" as const },
      score: {},
    };
    await render(<SongActionSheet song={pianoOnly} onClose={jest.fn()} onPlay={onPlay} />);

    expect(screen.getAllByText("ありません")).toHaveLength(2);
    await fireEvent.press(screen.getByTestId("song-action-play-vocal"));
    await fireEvent.press(screen.getByTestId("song-action-score"));
    expect(onPlay).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("song-action-play-piano"));
    expect(onPlay).toHaveBeenCalledWith(pianoOnly, "piano");
  });
  it("offers 耳コピで再生 only for a song that has the transcribed melody", async () => {
    const onPlay = jest.fn();
    const withTranscribed = { ...song, audio: { ...song.audio, transcribedMidiUrl: "https://example.com/t.midi" } };
    const { rerender } = await render(<SongActionSheet song={song} onClose={jest.fn()} onPlay={onPlay} />);
    expect(screen.queryByTestId("song-action-play-transcribed")).toBeNull();

    await rerender(<SongActionSheet song={withTranscribed} onClose={jest.fn()} onPlay={onPlay} />);
    await fireEvent.press(screen.getByTestId("song-action-play-transcribed"));
    expect(onPlay).toHaveBeenCalledWith(withTranscribed, "transcribed");
  });
});


import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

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

const mockLibrary = { offlineEntries: {} as Record<string, unknown> };
jest.mock("../../src/features/songs/useSongLibraryState", () => ({
  useSongLibraryState: () => ({ downloadSnapshot: { jobs: [] }, offlineEntries: mockLibrary.offlineEntries }),
}));

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: {
    downloadSongsBulk: jest.fn(async () => []),
    retryFailedBulkDownloads: jest.fn(async () => []),
    cancelBulkDownloads: jest.fn(() => 0),
    getBulkDownloadProgress: jest.fn(() => ({
      total: 0,
      queued: 0,
      downloading: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      progress: 0,
    })),
  },
}));

jest.mock("react-native/Libraries/Utilities/Platform", () => {
  const platform = jest.requireActual("react-native/Libraries/Utilities/Platform");
  return { ...platform, OS: "android", select: (o: Record<string, unknown>) => o.android ?? o.default };
});

import { downloadService } from "../../src/features/download/downloadService";
import { BulkDownloadMenu } from "../../src/ui/songs/BulkDownloadMenu";

function song(id: string) {
  return {
    id,
    title: id,
    updatedAt: "2026-02-17T00:00:00Z",
    audio: { vocalMp3Url: "v.mp3", pianoMp3Url: "p.mid", defaultSource: "vocal" as const },
    lyrics: { htmlUrl: "l.html" },
    score: { pdfUrl: "s.pdf" },
  };
}

function saved(id: string) {
  return {
    songId: id,
    updatedAt: "2026-02-17T00:00:00Z",
    downloadedAt: "2026-02-17T00:00:00Z",
    files: { vocalAudioPath: "v", pianoAudioPath: "p", lyricsPath: "l", scorePath: "s" },
  };
}

describe("BulkDownloadMenu", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("before anything starts, counts the songs already saved (not 完了 0 / 0)", async () => {
    mockLibrary.offlineEntries = { m40: saved("m40") };
    await render(
      <BulkDownloadMenu testIDPrefix="list" songs={[song("m40"), song("m41"), song("m42")]} scopeLabel="全3曲" downloadSnapshot={null} />
    );
    await fireEvent.press(screen.getByTestId("list-bulk-menu"));

    expect(screen.getByText(/ダウンロード済み 1 \/ 3 曲/)).toBeTruthy();
    expect(screen.queryByText(/完了 0 \/ 0/)).toBeNull();
    await fireEvent.press(screen.getByTestId("list-bulk-download"));
    expect(downloadService.downloadSongsBulk).toHaveBeenCalledTimes(1);
  });

  it("says so, and does nothing, when every song is already saved", async () => {
    mockLibrary.offlineEntries = { m40: saved("m40"), m41: saved("m41") };
    await render(
      <BulkDownloadMenu testIDPrefix="list" songs={[song("m40"), song("m41")]} scopeLabel="全2曲" downloadSnapshot={null} />
    );
    await fireEvent.press(screen.getByTestId("list-bulk-menu"));

    expect(screen.getByText(/ダウンロード済み 2 \/ 2 曲/)).toBeTruthy();
    expect(screen.getByText("すべてダウンロード済み")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("list-bulk-download"));
    expect(downloadService.downloadSongsBulk).not.toHaveBeenCalled();
  });

  it("tells, in Japanese, when the songs would not fit on the phone", async () => {
    const { Alert } = require("react-native");
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockLibrary.offlineEntries = {};
    (downloadService.downloadSongsBulk as jest.Mock).mockRejectedValueOnce(
      new Error("空き容量が足りません。3曲を保存するには、およそ110MBの空きが必要です（いまの空きは50MB）。")
    );
    await render(
      <BulkDownloadMenu testIDPrefix="list" songs={[song("m40"), song("m41"), song("m42")]} scopeLabel="全3曲" downloadSnapshot={null} />
    );
    await fireEvent.press(screen.getByTestId("list-bulk-menu"));
    await fireEvent.press(screen.getByTestId("list-bulk-download"));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith("ダウンロードを始められません", expect.stringContaining("空き容量が足りません"))
    );
    alert.mockRestore();
  });

  it("does not start a second bulk download while the first is being queued", async () => {
    mockLibrary.offlineEntries = {};
    let release!: () => void;
    (downloadService.downloadSongsBulk as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve([])))
    );
    await render(
      <BulkDownloadMenu testIDPrefix="list" songs={[song("m40"), song("m41")]} scopeLabel="全2曲" downloadSnapshot={null} />
    );
    await fireEvent.press(screen.getByTestId("list-bulk-menu"));
    await fireEvent.press(screen.getByTestId("list-bulk-download"));
    await fireEvent.press(screen.getByTestId("list-bulk-menu"));
    await fireEvent.press(screen.getByTestId("list-bulk-download"));

    expect(downloadService.downloadSongsBulk).toHaveBeenCalledTimes(1);
    release();
  });
});

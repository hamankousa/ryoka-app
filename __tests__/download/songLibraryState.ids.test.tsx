import { renderHook, waitFor } from "@testing-library/react-native";

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: {
    getSnapshot: () => ({ activeCount: 0, jobs: [], savedRevision: 0 }),
    subscribe: () => () => {},
    getJobBySongId: () => null,
    listOfflineEntries: jest.fn(async () => [
      {
        songId: "m45",
        updatedAt: "2026-02-17T00:00:00Z",
        downloadedAt: "2026-02-17T00:00:00Z",
        files: { vocalAudioPath: "v", pianoAudioPath: "p", lyricsPath: "l", scorePath: "s" },
      },
    ]),
    listDownloadMetas: jest.fn(async () => []),
  },
}));

jest.mock("../../src/features/player/audioEngine", () => ({
  audioEngine: { getSnapshot: () => ({ isPlaying: false }), subscribe: () => () => {} },
}));

jest.mock("../../src/features/player/globalPlayer", () => ({
  getGlobalPlayerState: () => null,
  subscribeGlobalPlayer: () => () => {},
}));

import { useSongLibraryState } from "../../src/features/songs/useSongLibraryState";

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

describe("useSongLibraryState song ids", () => {
  it("finds nothing saved for ids such as constructor or toString", async () => {
    const { result } = await renderHook(() => useSongLibraryState());
    await waitFor(() => expect(result.current.offlineEntries.m45).toBeTruthy());

    expect(result.current.getDownloadState(song("m45")).badge).toBe("済");
    expect(result.current.getDownloadState(song("constructor")).badge).toBe("未");
    expect(result.current.getDownloadState(song("toString")).badge).toBe("未");
    expect(result.current.offlineEntries.constructor).toBeUndefined();
  });
});

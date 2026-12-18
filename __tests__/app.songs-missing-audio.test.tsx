import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ReactNode } from "react";

jest.mock("expo-router", () => {
  const { Text } = jest.requireActual("react-native");
  return { Link: ({ children }: { children: ReactNode }) => <Text>{children}</Text> };
});

jest.mock("../src/features/player/audioEngine", () => ({
  audioEngine: {
    play: jest.fn(async () => {}),
    subscribe: jest.fn(() => () => {}),
    getSnapshot: jest.fn(() => ({
      isPlaying: false,
      uri: undefined,
      durationSec: 0,
      positionSec: 0,
      backend: "expo",
      tempoRate: 1,
      timbre: "triangle",
      octaveShift: 0,
      loopEnabled: false,
    })),
  },
}));

jest.mock("../src/features/download/downloadService", () => ({
  downloadService: {
    getSnapshot: () => ({ activeCount: 0, jobs: [] }),
    subscribe: () => () => {},
    getJobBySongId: () => null,
    listOfflineEntries: jest.fn(async () => []),
  },
}));

jest.mock("../src/ui/player/MiniPlayer", () => ({
  MiniPlayer: jest.fn(() => null),
}));

jest.mock("../src/features/songs/loadSongs", () => ({
  loadSongs: jest.fn(async () => ({
    version: "1",
    songs: [
      {
        id: "h26",
        title: "歌のない曲",
        updatedAt: "2026-02-17T00:00:00Z",
        audio: { pianoMp3Url: "https://example.com/h26.midi", defaultSource: "piano" },
        lyrics: { htmlUrl: "https://example.com/h26.html" },
        score: {},
      },
    ],
  })),
}));

import SongsScreen from "../app/songs";
import { audioEngine } from "../src/features/player/audioEngine";
import { MiniPlayer } from "../src/ui/player/MiniPlayer";

describe("songs screen (older list) with a song without a vocal recording", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn(async () => ({ text: async () => "<p>歌詞</p>" })) as unknown as typeof fetch;
  });

  it("cannot start the missing vocal, plays the piano part, and tells the player which parts exist", async () => {
    await render(<SongsScreen />);
    await screen.findByText("歌のない曲");

    // the vocal button does nothing for this song
    await fireEvent.press(screen.getByText("Vocal"));
    expect(audioEngine.play).not.toHaveBeenCalled();
    expect(screen.queryByText("この曲には音源（歌・ピアノ）がありません。")).toBeNull();

    await fireEvent.press(screen.getByText("Piano"));
    await waitFor(() =>
      expect(audioEngine.play).toHaveBeenCalledWith("https://example.com/h26.midi", expect.anything())
    );

    const lastProps = (MiniPlayer as unknown as jest.Mock).mock.calls.at(-1)[0];
    expect(lastProps.availableSources).toEqual(["piano"]);

    // asking the player for the vocal plays the part the song has instead of failing
    (audioEngine.play as jest.Mock).mockClear();
    await act(async () => {
      lastProps.onSelectSource("vocal");
    });
    await waitFor(() =>
      expect(audioEngine.play).toHaveBeenCalledWith("https://example.com/h26.midi", expect.anything())
    );
    expect(screen.queryByText(/この曲には音源/)).toBeNull();
  });
});

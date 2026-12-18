import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ReactNode } from "react";

const mockPush = jest.fn();
const mockPlayPlaylistFromIndex = jest.fn(async () => {});
const mockListPlaylists = jest.fn();
const mockGetPlaylist = jest.fn();
const mockCreatePlaylist = jest.fn();
const mockRenamePlaylist = jest.fn();
const mockDeletePlaylist = jest.fn(async () => {});
const mockAddSongToPlaylist = jest.fn(async () => {});
const mockRemoveSong = jest.fn();
const mockMoveSong = jest.fn();
const mockImportPlaylist = jest.fn();
const mockPlaylistListeners = new Set<() => void>();

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    dismissTo: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({ playlistId: "pl-1" }),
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

jest.mock("../src/features/playlists/playlistRepository", () => ({
  playlistRepository: {
    listPlaylists: mockListPlaylists,
    getPlaylist: mockGetPlaylist,
    createPlaylist: mockCreatePlaylist,
    renamePlaylist: mockRenamePlaylist,
    deletePlaylist: mockDeletePlaylist,
    addSongToPlaylist: mockAddSongToPlaylist,
    removeSong: mockRemoveSong,
    moveSong: mockMoveSong,
    importPlaylist: mockImportPlaylist,
    subscribe: (listener: () => void) => {
      mockPlaylistListeners.add(listener);
      return () => mockPlaylistListeners.delete(listener);
    },
  },
}));

const mockToggleShuffle = jest.fn();
const mockPlaySongWithQueue = jest.fn(async () => {});
let mockShuffleEnabled = false;

jest.mock("../src/features/player/audioEngine", () => ({
  audioEngine: {
    getSnapshot: () => ({ isPlaying: false }),
    subscribe: () => () => {},
  },
}));

// Like an iPhone: a piano-only song (MIDI) does not play here.
let mockPianoPlays = true;
jest.mock("../src/features/player/globalPlayer", () => ({
  canPlayOnThisDevice: (song: { audio: { vocalMp3Url?: string } }) => Boolean(song.audio.vocalMp3Url) || mockPianoPlays,
  playSongWithQueue: mockPlaySongWithQueue,
  getGlobalPlayerState: () => ({ shuffleEnabled: mockShuffleEnabled }),
  toggleShuffleGlobal: () => {
    mockShuffleEnabled = !mockShuffleEnabled;
    mockToggleShuffle();
  },
}));

jest.mock("../src/features/download/downloadService", () => ({
  downloadService: {
    getSnapshot: jest.fn(() => ({ activeCount: 0, jobs: [] })),
    subscribe: jest.fn(() => () => {}),
    getJobBySongId: jest.fn(() => null),
    listOfflineEntries: jest.fn(async () => []),
    listDownloadMetas: jest.fn(async () => []),
  },
}));

jest.mock("../src/features/playlists/playlistPlayback", () => ({
  playPlaylistFromIndex: mockPlayPlaylistFromIndex,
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
      {
        id: "a001",
        title: "ピアノだけの曲",
        updatedAt: "2026-02-17T00:00:00Z",
        audio: {
          pianoMp3Url: "https://example.com/a001.midi",
          defaultSource: "piano",
        },
        lyrics: { htmlUrl: "https://example.com/a001.html" },
        score: {},
      },
    ],
  })),
}));

describe("playlist screens", () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockPlayPlaylistFromIndex.mockReset();
    mockListPlaylists.mockReset();
    mockGetPlaylist.mockReset();
    mockCreatePlaylist.mockReset();
    mockRenamePlaylist.mockReset();
    mockDeletePlaylist.mockReset();
    mockAddSongToPlaylist.mockReset();
    mockRemoveSong.mockReset();
    mockMoveSong.mockReset();
    mockImportPlaylist.mockReset();
    mockPlaylistListeners.clear();
    mockToggleShuffle.mockReset();
    mockShuffleEnabled = false;
    mockPianoPlays = true;
  });

  it("starts 再生 and シャッフル from a song this device can play, past a piano-only song", async () => {
    mockPianoPlays = false;
    mockGetPlaylist.mockResolvedValue({
      id: "pl-1",
      name: "ピアノだけが先頭",
      items: [
        { songId: "a001", addedAt: "2026-02-20T00:00:00Z" },
        { songId: "m45", addedAt: "2026-02-20T00:00:01Z" },
      ],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    });

    const PlaylistDetailScreen = require("../app/(tabs)/playlist/[playlistId]").default;
    await render(<PlaylistDetailScreen />);
    await waitFor(() => {
      expect(screen.getByText("2曲目")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("playlist-play-start"));
    await fireEvent.press(screen.getByTestId("play-choice-vocal"));
    await waitFor(() => {
      expect(mockPlayPlaylistFromIndex).toHaveBeenCalledWith(expect.objectContaining({ id: "pl-1" }), 1, expect.any(Array), "vocal");
    });

    for (let i = 0; i < 5; i += 1) {
      await fireEvent.press(screen.getByTestId("playlist-shuffle-start"));
      await fireEvent.press(screen.getByTestId("play-choice-vocal"));
    }
    await waitFor(() => {
      expect(mockPlayPlaylistFromIndex).toHaveBeenCalledTimes(6);
    });
    for (const call of mockPlayPlaylistFromIndex.mock.calls as unknown as [unknown, number][]) {
      expect(call[1]).toBe(1);
    }
  });

  it("creates/imports/deletes playlists on list screen", async () => {
    mockListPlaylists.mockResolvedValue([
      {
        id: "pl-1",
        name: "通学",
        items: [{ songId: "m45", addedAt: "2026-02-20T00:00:00Z" }],
        createdAt: "2026-02-20T00:00:00Z",
        updatedAt: "2026-02-20T00:00:00Z",
      },
    ]);
    mockCreatePlaylist.mockResolvedValue({
      id: "pl-2",
      name: "練習",
      items: [],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    });
    mockImportPlaylist.mockResolvedValue({
      id: "pl-3",
      name: "通学 (2)",
      items: [],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    });

    const PlaylistsScreen = require("../app/(tabs)/playlists").default;
    await render(<PlaylistsScreen />);

    await waitFor(() => {
      expect(screen.getByText("通学")).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByTestId("playlist-create-name-input"), "練習");
    await fireEvent.press(screen.getByTestId("playlist-create-submit"));
    await waitFor(() => {
      expect(mockCreatePlaylist).toHaveBeenCalledWith("練習");
    });

    await fireEvent.press(screen.getByTestId("playlist-import-open"));
    await fireEvent.changeText(
      screen.getByTestId("playlist-import-input"),
      "schema: ryoka-playlist/v1\nname: 通学\nsongIds:\n  - m45\n  - x99\nexportedAt: 2026-02-20T00:00:00Z\n"
    );
    await fireEvent.press(screen.getByTestId("playlist-import-submit"));
    await waitFor(() => {
      // the whole playlist is made in one call (one save); the name gets its number there
      expect(mockImportPlaylist).toHaveBeenCalledWith("通学", ["m45", "x99"]);
    });
    expect(mockCreatePlaylist).toHaveBeenCalledTimes(1);
    expect(mockAddSongToPlaylist).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("playlist-edit-toggle"));
    await fireEvent.press(screen.getByTestId("playlist-delete-pl-1"));
    // Deleting asks first.
    expect(mockDeletePlaylist).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("playlist-delete-confirm"));
    await waitFor(() => {
      expect(mockDeletePlaylist).toHaveBeenCalledWith("pl-1");
    });
  });

  it("shows unknown items and plays selected row on detail screen", async () => {
    mockGetPlaylist.mockResolvedValue({
      id: "pl-1",
      name: "通学",
      items: [
        { songId: "m45", addedAt: "2026-02-20T00:00:00Z" },
        { songId: "x99", addedAt: "2026-02-20T00:00:01Z" },
      ],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    });
    mockRenamePlaylist.mockResolvedValue({
      id: "pl-1",
      name: "改名",
      items: [{ songId: "m45", addedAt: "2026-02-20T00:00:00Z" }],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:02Z",
    });
    mockRemoveSong.mockResolvedValue({
      id: "pl-1",
      name: "通学",
      items: [{ songId: "m45", addedAt: "2026-02-20T00:00:00Z" }],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:02Z",
    });

    const PlaylistDetailScreen = require("../app/(tabs)/playlist/[playlistId]").default;
    await render(<PlaylistDetailScreen />);

    await waitFor(() => {
      expect(screen.getByText("不明曲: x99")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("playlist-play-row-0"));
    await fireEvent.press(screen.getByTestId("play-choice-piano"));
    expect(mockPlayPlaylistFromIndex).toHaveBeenCalledWith(expect.objectContaining({ id: "pl-1" }), 0, expect.any(Array), "piano");

    await fireEvent.press(screen.getByTestId("playlist-row-more-1"));
    await fireEvent.press(screen.getByTestId("playlist-remove-row-1"));
    await waitFor(() => {
      expect(mockRemoveSong).toHaveBeenCalledWith("pl-1", { songId: "x99", addedAt: "2026-02-20T00:00:01Z" });
    });
  });

  it("plays all, shuffles, and reorders from the song menu on detail screen", async () => {
    const playlist = {
      id: "pl-1",
      name: "通学",
      items: [
        { songId: "m45", addedAt: "2026-02-20T00:00:00Z" },
        { songId: "x99", addedAt: "2026-02-20T00:00:01Z" },
      ],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    };
    mockGetPlaylist.mockResolvedValue(playlist);
    mockMoveSong.mockResolvedValue({ ...playlist, items: [playlist.items[1], playlist.items[0]] });

    const PlaylistDetailScreen = require("../app/(tabs)/playlist/[playlistId]").default;
    await render(<PlaylistDetailScreen />);

    await waitFor(() => {
      expect(screen.getByText("1曲目")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("playlist-shuffle-start"));
    await fireEvent.press(screen.getByTestId("play-choice-vocal"));
    await waitFor(() => {
      expect(mockPlayPlaylistFromIndex).toHaveBeenCalledWith(expect.objectContaining({ id: "pl-1" }), 0, expect.any(Array), "vocal");
    });
    expect(mockShuffleEnabled).toBe(true);

    await fireEvent.press(screen.getByTestId("playlist-play-start"));
    await fireEvent.press(screen.getByTestId("play-choice-vocal"));
    await waitFor(() => {
      expect(mockPlayPlaylistFromIndex).toHaveBeenCalledTimes(2);
    });
    expect(mockShuffleEnabled).toBe(false);

    await fireEvent.press(screen.getByTestId("playlist-play-row-0-more"));
    await fireEvent.press(screen.getByTestId("playlist-move-down-0"));
    await waitFor(() => {
      expect(mockMoveSong).toHaveBeenCalledWith("pl-1", { songId: "m45", addedAt: "2026-02-20T00:00:00Z" }, 1);
    });
  });

  it("shows the import error in Japanese and makes nothing", async () => {
    mockListPlaylists.mockResolvedValue([]);
    const PlaylistsScreen = require("../app/(tabs)/playlists").default;
    await render(<PlaylistsScreen />);
    await waitFor(() => expect(screen.getByText("まだプレイリストがありません")).toBeTruthy());

    await fireEvent.press(screen.getByTestId("playlist-import-open"));
    await fireEvent.changeText(screen.getByTestId("playlist-import-input"), "schema: [壊れた");
    await fireEvent.press(screen.getByTestId("playlist-import-submit"));

    await waitFor(() => {
      expect(screen.getByText(/共有された文字を読み取れませんでした。/)).toBeTruthy();
    });
    expect(mockImportPlaylist).not.toHaveBeenCalled();
  });

  it("makes one playlist on a quick double tap of 作成, even after the first is done", async () => {
    mockListPlaylists.mockResolvedValue([]);
    mockCreatePlaylist.mockResolvedValue({ id: "pl-5", name: "練習", items: [], createdAt: "x", updatedAt: "x" });
    let now = 1_000_000;
    const clock = jest.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const PlaylistsScreen = require("../app/(tabs)/playlists").default;
      await render(<PlaylistsScreen />);
      await waitFor(() => expect(screen.getByText("まだプレイリストがありません")).toBeTruthy());

      await fireEvent.changeText(screen.getByTestId("playlist-create-name-input"), "練習");
      await fireEvent.press(screen.getByTestId("playlist-create-submit"));
      await waitFor(() => expect(screen.getByText("プレイリスト「練習」を作りました。")).toBeTruthy());
      // the second tap lands after the first has finished and emptied the name box
      now += 200;
      await fireEvent.press(screen.getByTestId("playlist-create-submit"));
      expect(mockCreatePlaylist).toHaveBeenCalledTimes(1);

      // a later, deliberate tap still makes one (with the default name)
      now += 1500;
      await fireEvent.press(screen.getByTestId("playlist-create-submit"));
      await waitFor(() => expect(mockCreatePlaylist).toHaveBeenCalledTimes(2));
      expect(mockCreatePlaylist).toHaveBeenLastCalledWith("新しいプレイリスト");
    } finally {
      clock.mockRestore();
    }
  });

  it("imports only once when 取り込む is pressed twice quickly", async () => {
    mockListPlaylists.mockResolvedValue([]);
    let finishImport: (value: unknown) => void = () => {};
    mockImportPlaylist.mockImplementation(() => new Promise((resolve) => (finishImport = resolve)));
    const PlaylistsScreen = require("../app/(tabs)/playlists").default;
    await render(<PlaylistsScreen />);
    await waitFor(() => expect(screen.getByText("まだプレイリストがありません")).toBeTruthy());

    await fireEvent.press(screen.getByTestId("playlist-import-open"));
    await fireEvent.changeText(
      screen.getByTestId("playlist-import-input"),
      "schema: ryoka-playlist/v1\nname: 通学\nsongIds:\n  - m45\nexportedAt: x\n"
    );
    await fireEvent.press(screen.getByTestId("playlist-import-submit"));
    await fireEvent.press(screen.getByTestId("playlist-import-submit"));
    finishImport({ id: "pl-9", name: "通学", items: [], createdAt: "x", updatedAt: "x" });

    await waitFor(() => expect(screen.getByText("プレイリスト「通学」を取り込みました。")).toBeTruthy());
    expect(mockImportPlaylist).toHaveBeenCalledTimes(1);
  });

  it("shows changes made elsewhere (a song added from another screen)", async () => {
    const before = {
      id: "pl-1",
      name: "通学",
      items: [{ songId: "m45", addedAt: "2026-02-20T00:00:00Z" }],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    };
    mockListPlaylists.mockResolvedValue([before]);
    mockGetPlaylist.mockResolvedValue(before);
    const PlaylistsScreen = require("../app/(tabs)/playlists").default;
    const PlaylistDetailScreen = require("../app/(tabs)/playlist/[playlistId]").default;
    await render(
      <>
        <PlaylistsScreen />
        <PlaylistDetailScreen />
      </>
    );
    await waitFor(() => expect(screen.getAllByText("1曲").length).toBeGreaterThanOrEqual(2));

    const after = { ...before, items: [...before.items, { songId: "m45", addedAt: "2026-02-20T00:00:05Z" }] };
    mockListPlaylists.mockResolvedValue([after]);
    mockGetPlaylist.mockResolvedValue(after);
    mockPlaylistListeners.forEach((listener) => listener());

    await waitFor(() => {
      expect(screen.getAllByText("2曲").length).toBeGreaterThanOrEqual(2);
    });
  });

  it("takes out the chosen song only once, even when 外す is pressed twice", async () => {
    const playlist = {
      id: "pl-1",
      name: "通学",
      items: [
        { songId: "x98", addedAt: "2026-02-20T00:00:00Z" },
        { songId: "x99", addedAt: "2026-02-20T00:00:01Z" },
      ],
      createdAt: "2026-02-20T00:00:00Z",
      updatedAt: "2026-02-20T00:00:00Z",
    };
    mockGetPlaylist.mockResolvedValue(playlist);
    let finishRemove: (value: unknown) => void = () => {};
    mockRemoveSong.mockImplementation(() => new Promise((resolve) => (finishRemove = resolve)));

    const PlaylistDetailScreen = require("../app/(tabs)/playlist/[playlistId]").default;
    await render(<PlaylistDetailScreen />);
    await waitFor(() => expect(screen.getByText("不明曲: x98")).toBeTruthy());

    await fireEvent.press(screen.getByTestId("playlist-row-more-0"));
    const removeButton = screen.getByTestId("playlist-remove-row-0");
    await fireEvent.press(removeButton);
    await fireEvent.press(removeButton);
    finishRemove({ ...playlist, items: [playlist.items[1]] });

    await waitFor(() => expect(screen.getByText("プレイリストから外しました。")).toBeTruthy());
    expect(mockRemoveSong).toHaveBeenCalledTimes(1);
    expect(mockRemoveSong).toHaveBeenCalledWith("pl-1", { songId: "x98", addedAt: "2026-02-20T00:00:00Z" });
    expect(screen.getByText("不明曲: x99")).toBeTruthy();
  });
});

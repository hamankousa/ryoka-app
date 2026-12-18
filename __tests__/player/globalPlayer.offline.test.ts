jest.mock("../../src/features/player/audioEngine", () => ({
  audioEngine: {
    play: jest.fn(async () => {}),
    // a phone with the piano player (Android)
    canPlayMidi: jest.fn(() => true),
    pause: jest.fn(async () => {}),
    resume: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
    seek: jest.fn(async () => {}),
    setLoopEnabled: jest.fn(async () => {}),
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
      canSeek: true,
      canLoop: true,
      canControlTempo: false,
      canControlTimbre: false,
      canControlOctave: false,
    })),
  },
}));

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: {
    getUsableOfflineFiles: jest.fn(),
    getSnapshot: () => ({ activeCount: 0, jobs: [] }),
    subscribe: () => () => {},
    getJobBySongId: () => null,
    listOfflineEntries: jest.fn(async () => []),
    listDownloadMetas: jest.fn(async () => []),
    getSongDownloadMeta: jest.fn(async () => null),
    downloadSong: jest.fn(async () => "m45-1"),
    retrySongDownload: jest.fn(async () => "m45-2"),
    cancelSongDownload: jest.fn(),
    deleteSong: jest.fn(async () => {}),
  },
}));

import { downloadService } from "../../src/features/download/downloadService";
import { audioEngine } from "../../src/features/player/audioEngine";
import { playSongWithQueue } from "../../src/features/player/globalPlayer";

describe("globalPlayer offline priority", () => {
  beforeEach(() => {
    (audioEngine.play as jest.Mock).mockClear();
    (downloadService.getUsableOfflineFiles as jest.Mock).mockReset();
  });

  it("prefers offline path when available", async () => {
    const song = {
      id: "m45",
      title: "都ぞ弥生",
      updatedAt: "2026-02-17T00:00:00Z",
      audio: {
        vocalMp3Url: "https://example.com/vocal.mp3",
        pianoMp3Url: "https://example.com/piano.midi",
        defaultSource: "piano" as const,
      },
      lyrics: { htmlUrl: "https://example.com/lyrics.html" },
      score: { pdfUrl: "https://example.com/score.pdf" },
    };
    (downloadService.getUsableOfflineFiles as jest.Mock).mockResolvedValue({
      songId: "m45",
      vocalAudioPath: "file:///offline/audio/vocal/m45.mp3",
      pianoAudioPath: "file:///offline/audio/piano/m45.midi",
      lyricsPath: "file:///offline/lyrics/m45.html",
      scorePath: "file:///offline/score/m45.pdf",
    });

    await playSongWithQueue([song], song, "piano", false);
    expect(audioEngine.play).toHaveBeenCalledWith("file:///offline/audio/piano/m45.midi", expect.objectContaining({ title: expect.any(String) }));
  });

  it("streams the song when its saved file is gone from the phone", async () => {
    const song = {
      id: "m46",
      title: "m46",
      updatedAt: "2026-02-17T00:00:00Z",
      audio: {
        vocalMp3Url: "https://example.com/m46-vocal.mp3",
        pianoMp3Url: "https://example.com/m46-piano.midi",
        defaultSource: "vocal" as const,
      },
      lyrics: { htmlUrl: "https://example.com/lyrics.html" },
      score: { pdfUrl: "https://example.com/score.pdf" },
    };
    // saved, but the vocal file is missing (only what is really there is given)
    (downloadService.getUsableOfflineFiles as jest.Mock).mockResolvedValue({
      songId: "m46",
      pianoAudioPath: "file:///offline/audio/piano/m46.midi",
    });

    await playSongWithQueue([song], song, "vocal", false);
    expect(audioEngine.play).toHaveBeenLastCalledWith(
      "https://example.com/m46-vocal.mp3",
      expect.objectContaining({ title: expect.any(String) })
    );
  });
});

describe("globalPlayer queue", () => {
  const make = (id: string) => ({
    id,
    title: id,
    updatedAt: "2026-02-17T00:00:00Z",
    audio: { vocalMp3Url: `https://example.com/${id}.mp3`, pianoMp3Url: `https://example.com/${id}.mid`, defaultSource: "vocal" as const },
    lyrics: { htmlUrl: "https://example.com/l.html" },
    score: { pdfUrl: "https://example.com/s.pdf" },
  });

  it("exposes the queue and jumps to a queued song", async () => {
    const { getGlobalPlayerState, playQueueIndexGlobal } = require("../../src/features/player/globalPlayer");
    (downloadService.getUsableOfflineFiles as jest.Mock).mockResolvedValue(null);
    const songs = [make("a"), make("b"), make("c")];
    await playSongWithQueue(songs, songs[0], "vocal", false);
    expect(getGlobalPlayerState().queueIndex).toBe(0);
    expect(getGlobalPlayerState().queue.map((song: { id: string }) => song.id)).toEqual(["a", "b", "c"]);

    await playQueueIndexGlobal(2);
    expect(getGlobalPlayerState().currentSong?.id).toBe("c");
    expect(getGlobalPlayerState().queueIndex).toBe(2);
    expect(audioEngine.play).toHaveBeenLastCalledWith("https://example.com/c.mp3", expect.objectContaining({ title: expect.any(String) }));
  });
});

describe("globalPlayer with songs missing a recording", () => {
  const base = (id: string) => ({
    id,
    title: id,
    updatedAt: "2026-02-17T00:00:00Z",
    lyrics: { htmlUrl: "https://example.com/l.html" },
    score: {},
  });
  const both = (id: string) => ({
    ...base(id),
    audio: { vocalMp3Url: `https://example.com/${id}.mp3`, pianoMp3Url: `https://example.com/${id}.mid`, defaultSource: "vocal" as const },
  });
  const pianoOnly = (id: string) => ({
    ...base(id),
    audio: { pianoMp3Url: `https://example.com/${id}.mid`, defaultSource: "piano" as const },
  });
  const silent = (id: string) => ({ ...base(id), audio: { defaultSource: "vocal" as const } });

  beforeEach(() => {
    (audioEngine.play as jest.Mock).mockClear();
    (downloadService.getUsableOfflineFiles as jest.Mock).mockResolvedValue(null);
  });

  it("plays the piano part of a song without a vocal, and shows that it is the piano", async () => {
    const { getGlobalPlayerState } = require("../../src/features/player/globalPlayer");
    const song = pianoOnly("h26");
    await playSongWithQueue([song], song, "vocal", false);
    expect(audioEngine.play).toHaveBeenCalledWith("https://example.com/h26.mid", expect.objectContaining({ title: "h26" }));
    expect(getGlobalPlayerState().source).toBe("piano");
  });

  it("refuses a song without any recording and keeps it out of the queue", async () => {
    const { getGlobalPlayerState } = require("../../src/features/player/globalPlayer");
    const songs = [both("a"), silent("r03"), both("c")];

    await expect(playSongWithQueue(songs, songs[1], "vocal", false)).rejects.toThrow(
      "この曲には音源（歌・ピアノ）がありません。"
    );
    expect(audioEngine.play).not.toHaveBeenCalled();

    await playSongWithQueue(songs, songs[0], "vocal", false);
    expect(getGlobalPlayerState().queue.map((song: { id: string }) => song.id)).toEqual(["a", "c"]);
  });

  it("goes back to the chosen source on the next song that has it", async () => {
    const { getGlobalPlayerState, nextGlobal } = require("../../src/features/player/globalPlayer");
    const songs = [pianoOnly("h26"), both("m40")];
    await playSongWithQueue(songs, songs[0], "vocal", false);
    expect(getGlobalPlayerState().source).toBe("piano");

    await nextGlobal();
    expect(audioEngine.play).toHaveBeenLastCalledWith("https://example.com/m40.mp3", expect.objectContaining({ title: "m40" }));
    expect(getGlobalPlayerState().source).toBe("vocal");
  });
});


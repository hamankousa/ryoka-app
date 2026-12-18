const snapshot = {
  isPlaying: false,
  uri: "https://example.com/vocal.mp3" as string | undefined,
  durationSec: 180,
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
};

jest.mock("../../src/features/player/audioEngine", () => ({
  audioEngine: {
    play: jest.fn(async () => {}),
    pause: jest.fn(async () => {}),
    resume: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
    seek: jest.fn(async () => {}),
    setLoopEnabled: jest.fn(async () => {}),
    subscribe: jest.fn(() => () => {}),
    getSnapshot: jest.fn(() => snapshot),
  },
}));

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: { getUsableOfflineFiles: jest.fn(async () => null) },
}));

import { audioEngine } from "../../src/features/player/audioEngine";
import { cycleLoopModeGlobal, getGlobalPlayerState, playPauseGlobal, playSongWithQueue } from "../../src/features/player/globalPlayer";

// the player listens to the audio engine from the moment it is loaded
const engineListener = (audioEngine.subscribe as jest.Mock).mock.calls[0][0] as (snap: typeof snapshot) => void;

function song(id: string) {
  return {
    id,
    title: id,
    updatedAt: "2026-02-17T00:00:00Z",
    audio: {
      vocalMp3Url: `https://example.com/${id}.mp3`,
      pianoMp3Url: `https://example.com/${id}.midi`,
      defaultSource: "vocal" as const,
    },
    lyrics: { htmlUrl: `https://example.com/${id}.html` },
    score: { pdfUrl: `https://example.com/${id}.pdf` },
  };
}

async function finishSong(uri: string) {
  engineListener({ ...snapshot, uri, isPlaying: true, positionSec: 100, durationSec: 120 });
  engineListener({ ...snapshot, uri, isPlaying: false, positionSec: 120, durationSec: 120 });
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("play after a song has finished", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("starts the song over when it stopped at its end", async () => {
    snapshot.positionSec = 179.9;
    await playPauseGlobal();
    expect(audioEngine.seek).toHaveBeenCalledWith(0);
    expect(audioEngine.resume).toHaveBeenCalled();
  });

  it("continues from the same place when paused in the middle", async () => {
    snapshot.positionSec = 60;
    await playPauseGlobal();
    expect(audioEngine.seek).not.toHaveBeenCalled();
    expect(audioEngine.resume).toHaveBeenCalled();
  });
});

describe("play after the song could not load", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("loads it again instead of resuming the broken player (e.g. once back online)", async () => {
    await playSongWithQueue([song("m40")], song("m40"), "vocal", false);
    (audioEngine.play as jest.Mock).mockClear();
    snapshot.uri = "https://example.com/m40.mp3";
    snapshot.positionSec = 0;
    (snapshot as { error?: string }).error = "Source error";
    try {
      await playPauseGlobal();
      expect(audioEngine.resume).not.toHaveBeenCalled();
      expect(audioEngine.play).toHaveBeenCalledWith("https://example.com/m40.mp3", expect.objectContaining({ title: expect.any(String) }));
    } finally {
      delete (snapshot as { error?: string }).error;
    }
  });
});

describe("when a song ends", () => {
  const songs = [song("a"), song("b"), song("c")];

  beforeEach(() => {
    jest.clearAllMocks();
    while (getGlobalPlayerState().loopMode !== "off") {
      cycleLoopModeGlobal();
    }
  });

  it("goes on to the next song of the list, also with repeat off", async () => {
    await playSongWithQueue(songs, songs[0], "vocal", false);
    (audioEngine.play as jest.Mock).mockClear();
    await finishSong("https://example.com/a.mp3");
    expect(audioEngine.play).toHaveBeenCalledWith("https://example.com/b.mp3", expect.objectContaining({ title: expect.any(String) }));
  });

  it("stops after the last song with repeat off", async () => {
    await playSongWithQueue(songs, songs[2], "vocal", false);
    (audioEngine.play as jest.Mock).mockClear();
    await finishSong("https://example.com/c.mp3");
    expect(audioEngine.play).not.toHaveBeenCalled();
  });

  it("starts the list again after the last song with repeat all", async () => {
    cycleLoopModeGlobal();
    expect(getGlobalPlayerState().loopMode).toBe("playlist");
    await playSongWithQueue(songs, songs[2], "vocal", false);
    (audioEngine.play as jest.Mock).mockClear();
    await finishSong("https://example.com/c.mp3");
    expect(audioEngine.play).toHaveBeenCalledWith("https://example.com/a.mp3", expect.objectContaining({ title: expect.any(String) }));
  });
});

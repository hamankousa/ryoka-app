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
  downloadService: { getOfflineEntry: jest.fn(async () => null) },
}));

import { audioEngine } from "../../src/features/player/audioEngine";
import { playPauseGlobal } from "../../src/features/player/globalPlayer";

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

const mockSnapshot = {
  isPlaying: true,
  uri: undefined as string | undefined,
  durationSec: 120,
  positionSec: 30,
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
    getSnapshot: jest.fn(() => mockSnapshot),
  },
}));

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: { getOfflineEntry: jest.fn(async () => null), getUsableOfflineFiles: jest.fn(async () => null) },
}));

import { Platform } from "react-native";

import { downloadService } from "../../src/features/download/downloadService";
import { audioEngine } from "../../src/features/player/audioEngine";
import {
  PIANO_FAILED_NOTICE,
  PIANO_UNAVAILABLE_NOTICE,
  cycleLoopModeGlobal,
  getGlobalPlayerState,
  nextGlobal,
  playSongWithQueue,
  selectSourceGlobal,
} from "../../src/features/player/globalPlayer";
import { NATIVE_MIDI_UNSUPPORTED_MESSAGE } from "../../src/features/player/nativeMidiEngine";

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

const songs = [song("a"), song("b"), song("c")];
const play = audioEngine.play as jest.Mock;

function setLoopMode(mode: "off" | "playlist" | "track") {
  while (getGlobalPlayerState().loopMode !== mode) {
    cycleLoopModeGlobal();
  }
}

describe("next on the last song", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setLoopMode("off");
  });

  it("stops there with repeat off, instead of playing the same song again", async () => {
    await playSongWithQueue(songs, songs[2], "vocal", false);
    play.mockClear();

    await nextGlobal();

    expect(play).not.toHaveBeenCalled();
    expect(audioEngine.pause).toHaveBeenCalled();
    expect(audioEngine.seek).toHaveBeenCalledWith(120);
    expect(getGlobalPlayerState().currentSong?.id).toBe("c");
  });

  it("goes back to the first song with repeat all", async () => {
    setLoopMode("playlist");
    await playSongWithQueue(songs, songs[2], "vocal", false);
    play.mockClear();

    await nextGlobal();

    expect(play).toHaveBeenCalledWith("https://example.com/a.mp3", expect.anything());
    expect(getGlobalPlayerState().currentSong?.id).toBe("a");
  });

  it("still goes on to the next song in the middle of the list", async () => {
    await playSongWithQueue(songs, songs[0], "vocal", false);
    play.mockClear();

    await nextGlobal();

    expect(play).toHaveBeenCalledWith("https://example.com/b.mp3", expect.anything());
  });
});

describe("quick 歌⇔ピアノ switches", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setLoopMode("off");
  });

  it("plays only the last choice, also when the earlier one finishes looking up the saved files later", async () => {
    await playSongWithQueue(songs, songs[0], "vocal", false);
    play.mockClear();
    const lookups: Array<() => void> = [];
    (downloadService.getUsableOfflineFiles as jest.Mock).mockImplementation(
      () => new Promise((resolve) => lookups.push(() => resolve(null))),
    );

    try {
      const toPiano = selectSourceGlobal("piano");
      const toVocal = selectSourceGlobal("vocal");
      // the lookups answer in reverse order
      lookups[1]();
      lookups[0]();
      await Promise.all([toPiano, toVocal]);
    } finally {
      (downloadService.getUsableOfflineFiles as jest.Mock).mockImplementation(async () => null);
    }

    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith("https://example.com/a.mp3", expect.anything());
    expect(getGlobalPlayerState().sourceLabel).toBe("Vocal");
  });
});

describe("piano on a phone without a piano player", () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, "OS", { configurable: true, get: () => "ios" });
  });

  afterEach(() => {
    Object.defineProperty(Platform, "OS", { configurable: true, get: () => originalOs });
    play.mockImplementation(async () => {});
  });

  it("shows the sung track that actually plays, and says why", async () => {
    play.mockImplementation(async (uri: string) => {
      if (uri.endsWith(".midi")) {
        throw new Error(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
      }
    });

    await playSongWithQueue(songs, songs[0], "piano", false);

    // the lock screen names what plays, not the piano that could not
    expect(play).toHaveBeenLastCalledWith("https://example.com/a.mp3", { title: "a", artist: "歌" });
    expect(getGlobalPlayerState()).toMatchObject({ source: "vocal", sourceLabel: "Vocal", notice: PIANO_UNAVAILABLE_NOTICE });

    // the next song is chosen as the sung track it plays as; the notice goes away
    await nextGlobal();
    expect(play).toHaveBeenLastCalledWith("https://example.com/b.mp3", expect.anything());
    expect(getGlobalPlayerState().notice).toBeUndefined();
  });

  it("says the piano failed when it could not play for another reason", async () => {
    play.mockImplementation(async (uri: string) => {
      if (uri.endsWith(".midi")) {
        throw new Error("HTTP 404");
      }
    });

    await playSongWithQueue(songs, songs[1], "piano", false);

    expect(getGlobalPlayerState()).toMatchObject({ sourceLabel: "Vocal", notice: PIANO_FAILED_NOTICE });
  });
});

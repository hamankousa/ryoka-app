// A phone that cannot play the piano (iPhone, Expo Go) and songs that have only the piano part
// (manifest.v2.json has such songs, e.g. h26 and a001-a013).
const mockSnapshot = {
  isPlaying: false,
  uri: undefined as string | undefined,
  durationSec: 120,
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

jest.mock("../../src/features/player/audioEngine", () => {
  const { NATIVE_MIDI_UNSUPPORTED_MESSAGE } = jest.requireActual("../../src/features/player/nativeMidiEngine");
  // the player reads this while it is loaded, before the constants of this file are set
  const idle = { isPlaying: false, uri: undefined, durationSec: 0, positionSec: 0 };
  return {
    audioEngine: {
      play: jest.fn(async (uri: string) => {
        if (uri.endsWith(".midi")) {
          throw new Error(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
        }
      }),
      canPlayMidi: jest.fn(() => false),
      pause: jest.fn(async () => {}),
      resume: jest.fn(async () => {}),
      stop: jest.fn(async () => {}),
      seek: jest.fn(async () => {}),
      setLoopEnabled: jest.fn(async () => {}),
      subscribe: jest.fn(() => () => {}),
      getSnapshot: jest.fn(() => idle),
    },
  };
});

jest.mock("../../src/features/download/downloadService", () => ({
  downloadService: { getUsableOfflineFiles: jest.fn(async () => null) },
}));

import { audioEngine } from "../../src/features/player/audioEngine";
import {
  getGlobalPlayerState,
  nextGlobal,
  PIANO_ONLY_UNPLAYABLE_MESSAGE,
  playSongWithQueue,
} from "../../src/features/player/globalPlayer";

const engineListener = (audioEngine.subscribe as jest.Mock).mock.calls[0][0] as (snap: typeof mockSnapshot) => void;
const play = audioEngine.play as jest.Mock;
const canPlayMidi = audioEngine.canPlayMidi as jest.Mock;

function song(id: string, parts: { vocal?: boolean; piano?: boolean } = { vocal: true, piano: true }) {
  return {
    id,
    title: id,
    updatedAt: "2026-02-17T00:00:00Z",
    audio: {
      vocalMp3Url: parts.vocal ? `https://example.com/${id}.mp3` : undefined,
      pianoMp3Url: parts.piano ? `https://example.com/${id}.midi` : undefined,
      defaultSource: "vocal" as const,
    },
    lyrics: { htmlUrl: `https://example.com/${id}.html` },
    score: { pdfUrl: `https://example.com/${id}.pdf` },
  };
}

async function finishSong(uri: string) {
  engineListener({ ...mockSnapshot, uri, isPlaying: true, positionSec: 100, durationSec: 120 });
  engineListener({ ...mockSnapshot, uri, isPlaying: false, positionSec: 120, durationSec: 120 });
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const songs = [song("h25"), song("h26", { piano: true }), song("h27")];

describe("songs with only the piano part, on a phone without the piano player", () => {
  const unhandled = jest.fn();

  beforeAll(() => {
    process.on("unhandledRejection", unhandled);
  });

  afterAll(() => {
    process.off("unhandledRejection", unhandled);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    canPlayMidi.mockReturnValue(false);
  });

  it("are left out of the queue, so the song after one still plays when the first ends", async () => {
    await playSongWithQueue(songs, songs[0], "vocal", false);

    expect(getGlobalPlayerState().queue.map((item) => item.id)).toEqual(["h25", "h27"]);

    play.mockClear();
    await finishSong("https://example.com/h25.mp3");

    expect(play).not.toHaveBeenCalledWith("https://example.com/h26.midi", expect.anything());
    expect(play).toHaveBeenCalledWith("https://example.com/h27.mp3", expect.anything());
    expect(getGlobalPlayerState().currentSong?.id).toBe("h27");
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("are skipped by next as well", async () => {
    await playSongWithQueue(songs, songs[0], "vocal", false);
    play.mockClear();

    await nextGlobal();

    expect(play).toHaveBeenCalledWith("https://example.com/h27.mp3", expect.anything());
  });

  it("say this phone cannot play the song when chosen, instead of asking for the sung track it lacks", async () => {
    await expect(playSongWithQueue(songs, songs[1], "piano", false)).rejects.toThrow(PIANO_ONLY_UNPLAYABLE_MESSAGE);
    expect(PIANO_ONLY_UNPLAYABLE_MESSAGE).not.toContain("歌を選んでください");
  });

  it("stay in the queue where the piano plays", async () => {
    canPlayMidi.mockReturnValue(true);

    await playSongWithQueue(songs, songs[0], "vocal", false);

    expect(getGlobalPlayerState().queue.map((item) => item.id)).toEqual(["h25", "h26", "h27"]);
  });
});

describe("a song that fails to load at its turn", () => {
  const unhandled = jest.fn();

  beforeAll(() => {
    process.on("unhandledRejection", unhandled);
  });

  afterAll(() => {
    process.off("unhandledRejection", unhandled);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    canPlayMidi.mockReturnValue(true);
  });

  it("does not leave a failure nobody handles, and the player shows the song that failed", async () => {
    const queue = [song("b1"), song("b2"), song("b3")];
    await playSongWithQueue(queue, queue[0], "vocal", false);
    play.mockImplementationOnce(async () => {
      throw new Error("network down");
    });

    await finishSong("https://example.com/b1.mp3");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(unhandled).not.toHaveBeenCalled();
    expect(getGlobalPlayerState().currentSong?.id).toBe("b2");
  });
});

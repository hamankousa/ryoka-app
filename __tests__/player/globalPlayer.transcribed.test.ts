// 耳コピ: the melody a program wrote down from the vocal recording (a MIDI file), as a third
// source next to 歌 and ピアノ.
jest.mock("../../src/features/player/audioEngine", () => {
  // the player reads this while it is loaded, before the constants of this file are set
  const idle = { isPlaying: false, uri: undefined, durationSec: 0, positionSec: 0 };
  return {
    audioEngine: {
      play: jest.fn(async () => {}),
      canPlayMidi: jest.fn(() => true),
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
  downloadService: {
    getUsableOfflineFiles: jest.fn(async (songId: string) => ({
      vocalAudioPath: `file:///offline/vocal/${songId}.mp3`,
      pianoAudioPath: `file:///offline/piano/${songId}.midi`,
    })),
  },
}));

import { audioEngine } from "../../src/features/player/audioEngine";
import {
  canPlayOnThisDevice,
  getGlobalPlayerState,
  nextGlobal,
  playSongWithQueue,
  selectSourceGlobal,
  TRANSCRIBED_FAILED_NOTICE,
  TRANSCRIBED_ONLY_UNPLAYABLE_MESSAGE,
  TRANSCRIBED_UNAVAILABLE_NOTICE,
} from "../../src/features/player/globalPlayer";
import { NATIVE_MIDI_UNSUPPORTED_MESSAGE } from "../../src/features/player/nativeMidiEngine";

const play = audioEngine.play as jest.Mock;
const canPlayMidi = audioEngine.canPlayMidi as jest.Mock;

function song(id: string, transcribed = true) {
  return {
    id,
    title: id,
    updatedAt: "2026-12-23T00:00:00Z",
    audio: {
      vocalMp3Url: `https://example.com/vocal/${id}.mp3`,
      pianoMp3Url: `https://example.com/piano/${id}.midi`,
      transcribedMidiUrl: transcribed ? `https://example.com/transcribed/${id}.midi` : undefined,
      defaultSource: "vocal" as const,
    },
    lyrics: { htmlUrl: `https://example.com/${id}.html` },
    score: { pdfUrl: `https://example.com/${id}.pdf` },
  };
}

const songs = [song("m45"), song("h24", false), song("s08")];

describe("the melody transcribed from the vocal recording (耳コピ)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    play.mockImplementation(async () => {});
    canPlayMidi.mockImplementation(() => true);
  });

  it("plays from the content host when chosen, and the player says so", async () => {
    await playSongWithQueue(songs, songs[0], "transcribed", false);

    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(
      "https://example.com/transcribed/m45.midi",
      expect.objectContaining({ title: "m45", artist: "耳コピ", year: 1912 })
    );
    expect(getGlobalPlayerState().source).toBe("transcribed");
    expect(getGlobalPlayerState().sourceLabel).toBe("Transcribed");
    expect(getGlobalPlayerState().notice).toBeUndefined();
  });

  it("gives way to the piano part on a song without it, and comes back on the next song that has it", async () => {
    await playSongWithQueue(songs, songs[0], "transcribed", false);

    play.mockClear();
    await nextGlobal();
    expect(play).toHaveBeenCalledWith("file:///offline/piano/h24.midi", expect.anything());
    expect(getGlobalPlayerState().source).toBe("piano");

    play.mockClear();
    await nextGlobal();
    expect(play).toHaveBeenCalledWith("https://example.com/transcribed/s08.midi", expect.anything());
    expect(getGlobalPlayerState().source).toBe("transcribed");
  });

  it("can be switched to while a song plays", async () => {
    await playSongWithQueue(songs, songs[0], "vocal", false);
    play.mockClear();

    await selectSourceGlobal("transcribed");

    expect(play).toHaveBeenCalledWith("https://example.com/transcribed/m45.midi", expect.anything());
    expect(getGlobalPlayerState().source).toBe("transcribed");
  });

  it("plays the vocal instead, and says why, on a phone that cannot play MIDI", async () => {
    play.mockImplementation(async (uri: string) => {
      if (uri.endsWith(".midi")) {
        throw new Error(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
      }
    });

    await playSongWithQueue(songs, songs[0], "transcribed", false);

    expect(play).toHaveBeenLastCalledWith("file:///offline/vocal/m45.mp3", expect.anything());
    expect(getGlobalPlayerState().source).toBe("vocal");
    expect(getGlobalPlayerState().notice).toBe(TRANSCRIBED_UNAVAILABLE_NOTICE);
  });

  it("plays the vocal instead when its file cannot be loaded (e.g. no connection)", async () => {
    play.mockImplementation(async (uri: string) => {
      if (uri.endsWith(".midi")) {
        throw new Error("network");
      }
    });

    await playSongWithQueue(songs, songs[0], "transcribed", false);

    expect(getGlobalPlayerState().source).toBe("vocal");
    expect(getGlobalPlayerState().notice).toBe(TRANSCRIBED_FAILED_NOTICE);
  });

  // The content side only adds the melody to songs with a vocal recording. Should that ever
  // change, a song with nothing else still plays where MIDI plays.
  describe("on a song that has nothing else", () => {
    const only = {
      ...song("x01"),
      audio: { transcribedMidiUrl: "https://example.com/transcribed/x01.midi", defaultSource: "vocal" as const },
    };

    it("plays, as the last stand-in, where MIDI plays", async () => {
      expect(canPlayOnThisDevice(only)).toBe(true);

      await playSongWithQueue([songs[0], only], only, "vocal", false);

      expect(play).toHaveBeenCalledWith("https://example.com/transcribed/x01.midi", expect.anything());
      expect(getGlobalPlayerState().source).toBe("transcribed");
    });

    it("is refused with its own reason where MIDI does not play", async () => {
      canPlayMidi.mockImplementation(() => false);

      expect(canPlayOnThisDevice(only)).toBe(false);
      await expect(playSongWithQueue([only], only, "transcribed", false)).rejects.toThrow(
        TRANSCRIBED_ONLY_UNPLAYABLE_MESSAGE,
      );
      expect(play).not.toHaveBeenCalled();
    });
  });
});

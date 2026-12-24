const mockPlayers: Array<{
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  remove: jest.Mock;
  setActiveForLockScreen: jest.Mock;
  clearLockScreenControls: jest.Mock;
  replace: jest.Mock;
  updateLockScreenMetadata: jest.Mock;
  loop: boolean;
  emit: (status: Record<string, unknown>) => void;
}> = [];

jest.mock("expo-audio", () => ({
  setAudioModeAsync: jest.fn(async () => {}),
  createAudioPlayer: jest.fn(() => {
    let listener: ((status: Record<string, unknown>) => void) | undefined;
    const player = {
      play: jest.fn(),
      pause: jest.fn(),
      seekTo: jest.fn(async () => {}),
      remove: jest.fn(),
      setActiveForLockScreen: jest.fn(),
      clearLockScreenControls: jest.fn(),
      replace: jest.fn(),
      updateLockScreenMetadata: jest.fn(),
      loop: false,
      addListener: jest.fn((_event: string, callback: (status: Record<string, unknown>) => void) => {
        listener = callback;
      }),
      emit: (status: Record<string, unknown>) => listener?.(status),
    };
    mockPlayers.push(player);
    return player;
  }),
}));

import { Platform } from "react-native";
import { AudioEngine } from "../../src/features/player/audioEngine";
import { NATIVE_MIDI_UNSUPPORTED_MESSAGE } from "../../src/features/player/nativeMidiEngine";
import { MidiPlaybackSnapshot } from "../../src/features/player/webMidiEngine";

function createWebMidiStub() {
  const snapshot: MidiPlaybackSnapshot = {
    isPlaying: false,
    positionSec: 0,
    durationSec: 0,
    midiNotes: undefined,
    tempoRate: 1,
    timbre: "triangle",
    octaveShift: 0,
    loopEnabled: false,
    drumMode: "taiko",
    hasDrums: false,
    chordsEnabled: false,
    chordVoice: "melody",
  };
  return {
    play: jest.fn(async () => {}),
    pause: jest.fn(async () => {}),
    resume: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
    seek: jest.fn(async () => {}),
    setTempo: jest.fn(async () => {}),
    setTimbre: jest.fn(async () => {}),
    setOctaveShift: jest.fn(async () => {}),
    setChordsEnabled: jest.fn(async () => {}),
    setChordVoice: jest.fn(async () => {}),
    setLoopEnabled: jest.fn(async () => {}),
    subscribe: jest.fn((listener: (next: MidiPlaybackSnapshot) => void) => {
      listener(snapshot);
      return () => {};
    }),
  };
}

function createNativeMidiStub({ supported }: { supported: boolean }) {
  let listener:
    | ((snapshot: {
        isPlaying: boolean;
        uri?: string;
        error?: string;
        positionSec: number;
        durationSec: number;
        midiNotes?: Array<{ noteNumber: number; startSec: number; endSec: number }>;
        tempoRate: number;
        timbre: "triangle" | "sine" | "square" | "sawtooth" | "piano";
        octaveShift: number;
        loopEnabled: boolean;
      }) => void)
    | null = null;
  let positionListener: ((positionSec: number) => void) | null = null;
  const emit = (patch: Record<string, unknown>) => {
    if (!listener) {
      return;
    }
    listener({
      isPlaying: false,
      positionSec: 0,
      durationSec: 12,
      tempoRate: 1,
      timbre: "triangle",
      octaveShift: 0,
      loopEnabled: false,
      drumMode: "taiko",
      hasDrums: true,
      ...(patch as any),
    });
  };

  return {
    isSupported: jest.fn(() => supported),
    play: jest.fn(async (uri: string) => {
      emit({ isPlaying: true, uri, positionSec: 0 });
    }),
    pause: jest.fn(async () => {
      emit({ isPlaying: false });
    }),
    resume: jest.fn(async () => {
      emit({ isPlaying: true });
    }),
    stop: jest.fn(async () => {
      emit({ isPlaying: false, positionSec: 0 });
    }),
    unload: jest.fn(async () => {
      emit({ isPlaying: false, positionSec: 0 });
    }),
    seek: jest.fn(async (positionSec: number) => {
      emit({ positionSec });
    }),
    setTempo: jest.fn(async (tempoRate: number) => {
      emit({ tempoRate });
    }),
    setTimbre: jest.fn(async (timbre: string) => {
      emit({ timbre });
    }),
    setChordsEnabled: jest.fn(async () => {}),
    setChordVoice: jest.fn(async (chordVoice: string) => {
      emit({ chordVoice });
    }),
    setOctaveShift: jest.fn(async (octaveShift: number) => {
      emit({ octaveShift });
    }),
    setLoopEnabled: jest.fn(async (loopEnabled: boolean) => {
      emit({ loopEnabled });
    }),
    setDrumMode: jest.fn(async (drumMode: string) => {
      emit({ drumMode });
    }),
    subscribePosition: jest.fn((next: (positionSec: number) => void) => {
      positionListener = next;
      return () => {
        positionListener = null;
      };
    }),
    emitPosition: (positionSec: number) => positionListener?.(positionSec),
    subscribe: jest.fn(
      (
        next: (snapshot: {
          isPlaying: boolean;
          uri?: string;
          error?: string;
          positionSec: number;
          durationSec: number;
          midiNotes?: Array<{ noteNumber: number; startSec: number; endSec: number }>;
          tempoRate: number;
          timbre: "triangle" | "sine" | "square" | "sawtooth" | "piano";
          octaveShift: number;
          loopEnabled: boolean;
        }) => void,
      ) => {
        listener = next;
        next({
          isPlaying: false,
          positionSec: 0,
          durationSec: 0,
          tempoRate: 1,
          timbre: "triangle",
          octaveShift: 0,
          loopEnabled: false,
        });
        return () => {
          listener = null;
        };
      },
    ),
  };
}

describe("AudioEngine background playback", () => {
  it("keeps the sung track playing in the background and shows it on the lock screen", async () => {
    const { setAudioModeAsync } = require("expo-audio");
    const engine = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: createNativeMidiStub({ supported: true }) as any,
    });

    await engine.play("https://example.com/m45.mp3", { title: "都ぞ弥生", artist: "明治四十五年寮歌" });

    expect(setAudioModeAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ shouldPlayInBackground: true, interruptionModeAndroid: "doNotMix" })
    );
    const player = mockPlayers[mockPlayers.length - 1];
    expect(player.setActiveForLockScreen).toHaveBeenCalledWith(
      true,
      expect.objectContaining({ title: "都ぞ弥生", artist: "明治四十五年寮歌" }),
      expect.anything()
    );

    const { createAudioPlayer } = require("expo-audio");
    expect(createAudioPlayer).toHaveBeenLastCalledWith(
      { uri: "https://example.com/m45.mp3" },
      expect.objectContaining({ keepAudioSessionActive: Platform.OS === "ios" })
    );
    const created = mockPlayers.length;

    // The next song plays in the same player: the notification that keeps Android playing in
    // the background is never taken down, so it also works with the screen off.
    await engine.play("https://example.com/m40.mp3", { title: "一帯ゆるき" });
    expect(mockPlayers.length).toBe(created);
    expect(player.replace).toHaveBeenCalledWith({ uri: "https://example.com/m40.mp3" });
    expect(player.clearLockScreenControls).not.toHaveBeenCalled();
    expect(player.remove).not.toHaveBeenCalled();
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(player.updateLockScreenMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ title: "一帯ゆるき" })
    );
  });

  it.each(["ios", "android"])("keeps what each phone needs between two songs (%s)", async (os) => {
    const original = Platform.OS;
    Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
    try {
      const { createAudioPlayer } = require("expo-audio");
      const engine = new AudioEngine({
        webMidi: createWebMidiStub() as any,
        nativeMidi: createNativeMidiStub({ supported: true }) as any,
      });
      await engine.play("https://example.com/m45.mp3", { title: "都ぞ弥生" });
      // iPhone: the audio session stays open for the next song; Android: the focus is given
      // back on pause, so the app listened to before can resume
      expect(createAudioPlayer).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ keepAudioSessionActive: os === "ios" })
      );
      const player = mockPlayers[mockPlayers.length - 1];
      player.pause.mockClear();
      await engine.play("https://example.com/m40.mp3", { title: "一帯ゆるき" });
      // iPhone: paused before the swap, else iOS starts the new song by itself after loading
      const order = (fn: jest.Mock) => fn.mock.invocationCallOrder[0];
      if (os === "ios") {
        expect(order(player.pause)).toBeLessThan(order(player.replace));
      } else {
        expect(player.pause).not.toHaveBeenCalled();
      }
    } finally {
      Object.defineProperty(Platform, "OS", { configurable: true, get: () => original });
    }
  });

  it("does not read the previous song's last report as the end of the next one", async () => {
    const engine = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: createNativeMidiStub({ supported: true }) as any,
    });
    await engine.play("https://example.com/m45.mp3", { title: "都ぞ弥生" });
    const player = mockPlayers[mockPlayers.length - 1];
    player.emit({ isLoaded: true, playing: true, currentTime: 179, duration: 180 });

    await engine.play("https://example.com/m40.mp3", { title: "一帯ゆるき" });
    // sent by the old song just before the swap, arriving late
    player.emit({ isLoaded: true, playing: false, currentTime: 180, duration: 180, didJustFinish: true });
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, positionSec: 0, uri: "https://example.com/m40.mp3" });

    // the new song's own reports are taken
    player.emit({ isLoaded: true, playing: true, currentTime: 0.3, duration: 150 });
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, positionSec: 0.3, durationSec: 150 });
  });

  it("hands the lock screen to the piano and back", async () => {
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: nativeMidi as any });

    await engine.play("https://example.com/m45.mp3", { title: "都ぞ弥生" });
    const sung = mockPlayers[mockPlayers.length - 1];

    await engine.play("https://example.com/m45.midi", { title: "都ぞ弥生" });
    expect(sung.clearLockScreenControls).toHaveBeenCalled();
    expect(sung.remove).toHaveBeenCalled();

    await engine.play("https://example.com/m40.mp3", { title: "一帯ゆるき" });
    const next = mockPlayers[mockPlayers.length - 1];
    expect(next).not.toBe(sung);
    expect(next.setActiveForLockScreen).toHaveBeenCalledWith(
      true,
      expect.objectContaining({ title: "一帯ゆるき" }),
      expect.anything()
    );
  });

  it("passes the song's name on to the piano player", async () => {
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: nativeMidi as any });

    await engine.play("https://example.com/m45.midi", { title: "都ぞ弥生" });

    expect(nativeMidi.play).toHaveBeenCalledWith("https://example.com/m45.midi", { title: "都ぞ弥生" });
  });
});

describe("AudioEngine native-midi backend", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 404,
      arrayBuffer: async () => new ArrayBuffer(0),
    })) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("uses native-midi backend for midi on native platforms", async () => {
    const webMidi = createWebMidiStub();
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({
      webMidi: webMidi as any,
      nativeMidi: nativeMidi as any,
    });

    await engine.play("https://example.com/m45.midi");

    expect(nativeMidi.play).toHaveBeenCalledWith("https://example.com/m45.midi", undefined);
    expect(engine.getSnapshot().backend).toBe("native-midi");
    expect(engine.getSnapshot().isPlaying).toBe(true);
  });

  it("applies tempo/timbre/loop/seek controls to native engine", async () => {
    const webMidi = createWebMidiStub();
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({
      webMidi: webMidi as any,
      nativeMidi: nativeMidi as any,
    });
    await engine.play("https://example.com/m45.midi");

    await engine.setTempo(1.5);
    await engine.setTimbre("piano");
    await engine.setLoopEnabled(true);
    await engine.seek(8);

    expect(nativeMidi.setTempo).toHaveBeenCalledWith(1.5);
    expect(nativeMidi.setTimbre).toHaveBeenCalledWith("piano");
    expect(nativeMidi.setLoopEnabled).toHaveBeenCalledWith(true);
    expect(nativeMidi.seek).toHaveBeenCalledWith(8);
  });

  it("passes the instrument chosen for the chords to the native engine", async () => {
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: nativeMidi as any });
    await engine.play("https://example.com/m45.midi");
    await engine.setChordVoice("guitar");
    expect(engine.getSnapshot().chordVoice).toBe("guitar");
    expect(nativeMidi.setChordVoice).toHaveBeenLastCalledWith("guitar");
  });

  it("offers the drum setting and passes it to the native engine", async () => {
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: nativeMidi as any,
    });
    await engine.play("https://example.com/m45.midi");

    expect(engine.getSnapshot().canControlDrums).toBe(true);
    expect(engine.getSnapshot().hasDrums).toBe(true);

    await engine.setDrumMode("off");

    expect(nativeMidi.setDrumMode).toHaveBeenLastCalledWith("off");
    expect(engine.getSnapshot().drumMode).toBe("off");
  });

  it("throws user-facing fallback error when native midi is unavailable", async () => {
    const webMidi = createWebMidiStub();
    const nativeMidi = createNativeMidiStub({ supported: false });
    const engine = new AudioEngine({
      webMidi: webMidi as any,
      nativeMidi: nativeMidi as any,
    });

    await expect(engine.play("https://example.com/m45.midi")).rejects.toThrow(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
    // and the player shows why, instead of nothing happening
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, error: NATIVE_MIDI_UNSUPPORTED_MESSAGE });
  });

  it("tells whether this device plays the piano, so piano-only songs are left out where it does not", () => {
    const withPiano = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: createNativeMidiStub({ supported: true }) as any,
    });
    const withoutPiano = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: createNativeMidiStub({ supported: false }) as any,
    });

    expect(withPiano.canPlayMidi()).toBe(true);
    expect(withoutPiano.canPlayMidi()).toBe(false);
  });
});

describe("AudioEngine mp3 playback (expo-audio)", () => {
  it("plays, reports progress, pauses, seeks, loops and releases the previous player", async () => {
    const engine = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: createNativeMidiStub({ supported: true }) as any,
    });

    await engine.play("https://example.com/m45.mp3");
    const first = mockPlayers[mockPlayers.length - 1];
    expect(first.play).toHaveBeenCalled();
    expect(engine.getSnapshot()).toMatchObject({ backend: "expo", isPlaying: true });

    first.emit({ isLoaded: true, playing: true, currentTime: 12.5, duration: 180 });
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, positionSec: 12.5, durationSec: 180 });

    await engine.pause();
    expect(first.pause).toHaveBeenCalled();
    await engine.seek(30);
    expect(first.seekTo).toHaveBeenCalledWith(30);
    await engine.setLoopEnabled(true);
    expect(first.loop).toBe(true);

    await engine.play("https://example.com/t02.mp3");
    expect(first.replace).toHaveBeenCalledWith({ uri: "https://example.com/t02.mp3" });
    expect(first.remove).not.toHaveBeenCalled();
    expect(mockPlayers[mockPlayers.length - 1]).toBe(first);
    expect(first.loop).toBe(true);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, uri: "https://example.com/t02.mp3", positionSec: 0 });

    // stopping for good (here: the piano takes over) releases the player
    await engine.play("https://example.com/t02.midi");
    expect(first.remove).toHaveBeenCalled();
  });

  it("stops showing 'playing' when the song cannot load (offline, missing file)", async () => {
    const engine = new AudioEngine({
      webMidi: createWebMidiStub() as any,
      nativeMidi: createNativeMidiStub({ supported: true }) as any,
    });

    await engine.play("https://example.com/m45.mp3");
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, error: undefined });

    // what expo-audio sends on Android when the load fails: the error alone, no isLoaded
    mockPlayers[mockPlayers.length - 1].emit({ error: "Source error" });
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, error: "Source error" });

    // a new attempt starts clean
    await engine.play("https://example.com/m45.mp3");
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, error: undefined });
  });
});

/** Lets the awaits that are already resolved run. */
async function settle() {
  for (let step = 0; step < 20; step += 1) {
    await Promise.resolve();
  }
}

describe("AudioEngine when choices come quickly one after another", () => {
  it("plays the piano when it was chosen while the sung track was still getting ready", async () => {
    const { setAudioModeAsync } = require("expo-audio");
    const callsBefore = setAudioModeAsync.mock.calls.length;
    let audioModeReady: () => void = () => {};
    setAudioModeAsync.mockImplementationOnce(() => new Promise<void>((resolve) => (audioModeReady = resolve)));
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: nativeMidi as any });
    const playersBefore = mockPlayers.length;

    const sung = engine.play("https://example.com/m45.mp3");
    await settle();
    // the sung track is waiting for the audio mode
    expect(setAudioModeAsync).toHaveBeenCalledTimes(callsBefore + 1);
    await engine.play("https://example.com/m45.midi");
    audioModeReady();
    await sung;

    // the sung track never started, and the piano was not stopped by it
    expect(mockPlayers.length).toBe(playersBefore);
    expect(nativeMidi.unload).not.toHaveBeenCalled();
    expect(engine.getSnapshot()).toMatchObject({ backend: "native-midi", isPlaying: true, uri: "https://example.com/m45.midi" });
  });

  it("plays the sung track when it was chosen while the piano was still loading", async () => {
    const nativeMidi = createNativeMidiStub({ supported: true });
    let pianoLoaded: () => void = () => {};
    nativeMidi.play.mockImplementationOnce(() => new Promise<void>((resolve) => (pianoLoaded = resolve)));
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: nativeMidi as any });

    const piano = engine.play("https://example.com/m45.midi");
    await settle();
    expect(nativeMidi.play).toHaveBeenCalledTimes(1);
    await engine.play("https://example.com/m45.mp3");
    pianoLoaded();
    await piano;

    expect(nativeMidi.unload).toHaveBeenCalled();
    expect(engine.getSnapshot()).toMatchObject({ backend: "expo", isPlaying: true, uri: "https://example.com/m45.mp3" });
  });
});

describe("AudioEngine pitch guide position", () => {
  it("passes on every frame of the playing MIDI player, and only of that one", async () => {
    const nativeMidi = createNativeMidiStub({ supported: true });
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: nativeMidi as any });
    const heard: number[] = [];
    engine.subscribePosition((positionSec) => heard.push(positionSec));

    await engine.play("https://example.com/m45.midi");
    nativeMidi.emitPosition(1.25);
    expect(heard[heard.length - 1]).toBe(1.25);

    await engine.play("https://example.com/m45.mp3");
    nativeMidi.emitPosition(3);
    expect(heard).not.toContain(3);
  });

  it("keeps the notes of only the last few songs in memory", () => {
    const engine = new AudioEngine({ webMidi: createWebMidiStub() as any, nativeMidi: createNativeMidiStub({ supported: true }) as any });
    const internals = engine as unknown as {
      rememberMidiNotes(uri: string, notes: unknown[]): void;
      midiNotesCache: Map<string, unknown>;
    };

    for (let index = 0; index < 20; index += 1) {
      internals.rememberMidiNotes(`https://example.com/${index}.midi`, []);
    }

    expect(internals.midiNotesCache.size).toBeLessThanOrEqual(8);
    expect(internals.midiNotesCache.has("https://example.com/19.midi")).toBe(true);
    expect(internals.midiNotesCache.has("https://example.com/0.midi")).toBe(false);
  });
});

type FakePlayer = {
  uri: string;
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  remove: jest.Mock;
  playing: boolean;
  currentTime: number;
  loop: boolean;
  isLoaded: boolean;
  /** The browser has read the start of the file (on iPhone only after play). */
  load: () => void;
};
const mockPlayers: FakePlayer[] = [];

jest.mock("expo-audio", () => ({
  setAudioModeAsync: jest.fn(async () => {}),
  createAudioPlayer: jest.fn(({ uri }: { uri: string }) => {
    const listeners: Array<(status: Record<string, unknown>) => void> = [];
    const player = {
      isLoaded: false,
      load: () => {
        player.isLoaded = true;
        [...listeners].forEach((listener) => listener({ isLoaded: true, playing: player.playing, currentTime: player.currentTime, duration: 180 }));
      },
      uri,
      playing: false,
      currentTime: 0,
      loop: false,
      play: jest.fn(() => {
        player.playing = true;
      }),
      pause: jest.fn(() => {
        player.playing = false;
      }),
      seekTo: jest.fn(async (sec: number) => {
        // Safari forgets a place asked for before the file is read
        if (player.isLoaded) {
          player.currentTime = sec;
        }
      }),
      remove: jest.fn(),
      addListener: jest.fn((_event: string, listener: (status: Record<string, unknown>) => void) => {
        listeners.push(listener);
        return { remove: () => listeners.splice(listeners.indexOf(listener), 1) };
      }),
    };
    mockPlayers.push(player);
    return player;
  }),
}));
jest.mock("../../src/features/player/webPlaybackSession", () => ({ prepareWebPlaybackSession: jest.fn(async () => {}) }));

import { Platform } from "react-native";

import { AudioEngine } from "../../src/features/player/audioEngine";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SONG = "https://example.com/vocal.mp3";

describe("AudioEngine in a browser, after another app was in front", () => {
  const originalOs = Platform.OS;
  const originalFetch = global.fetch;
  const originals = {
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };
  const originalCreate = URL.createObjectURL;
  let listeners: Array<() => void> = [];

  function open(userAgent: string) {
    listeners = [];
    const fakeDocument = {
      visibilityState: "visible",
      addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
      removeEventListener: () => undefined,
    };
    Object.defineProperty(globalThis, "document", { value: fakeDocument, configurable: true, writable: true });
    Object.defineProperty(globalThis, "navigator", { value: { userAgent }, configurable: true, writable: true });
  }

  function leaveAndReturn() {
    const page = (globalThis as unknown as { document: { visibilityState: string } }).document;
    for (const visibilityState of ["hidden", "visible"]) {
      page.visibilityState = visibilityState;
      listeners.forEach((listener) => listener());
    }
  }

  beforeEach(() => {
    mockPlayers.length = 0;
    Object.defineProperty(Platform, "OS", { value: "web", configurable: true });
    URL.createObjectURL = jest.fn(() => "blob:copy");
    global.fetch = jest.fn(async () => ({ ok: true, blob: async () => ({}) })) as unknown as typeof fetch;
  });

  afterEach(() => {
    Object.defineProperty(Platform, "OS", { value: originalOs, configurable: true });
    URL.createObjectURL = originalCreate;
    global.fetch = originalFetch;
    for (const name of ["document", "navigator"] as const) {
      const before = originals[name];
      if (before) {
        Object.defineProperty(globalThis, name, before);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  async function pausedSong() {
    const engine = new AudioEngine();
    await engine.play(SONG);
    await new Promise((resolve) => setTimeout(resolve, 0));
    mockPlayers[0].load();
    mockPlayers[0].currentTime = 42;
    await engine.pause();
    return engine;
  }

  it("plays the sung track on with a new player from the same place on iPhone", async () => {
    open(IPHONE);
    const engine = await pausedSong();
    leaveAndReturn();

    await engine.resume();
    mockPlayers[1].load();

    expect(mockPlayers).toHaveLength(2);
    expect(mockPlayers[0].remove).toHaveBeenCalled();
    expect(mockPlayers[1]).toMatchObject({ uri: "blob:copy", currentTime: 42, playing: true });

    // once is enough
    await engine.pause();
    await engine.resume();
    expect(mockPlayers).toHaveLength(2);
    // and again after the next time away, also from the copy
    await engine.pause();
    leaveAndReturn();
    await engine.resume();
    mockPlayers[2].load();
    expect(mockPlayers).toHaveLength(3);
    expect(mockPlayers[2]).toMatchObject({ uri: "blob:copy", currentTime: 42, playing: true });
  });

  it("goes to the last place asked for when the listener moves again before the file is read", async () => {
    open(IPHONE);
    const engine = await pausedSong();
    await engine.seek(90);
    expect(mockPlayers).toHaveLength(2);
    await engine.seek(120);
    await engine.resume();
    mockPlayers[1].load();
    expect(mockPlayers[1]).toMatchObject({ currentTime: 120, playing: true });
    // later reports do not pull it back
    mockPlayers[1].currentTime = 125;
    mockPlayers[1].load();
    expect(mockPlayers[1].currentTime).toBe(125);
  });

  it("keeps the player while the copy that can be entered in the middle is not there yet", async () => {
    open(IPHONE);
    global.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
    const engine = await pausedSong();
    leaveAndReturn();
    await engine.resume();
    expect(mockPlayers).toHaveLength(1);
    expect(mockPlayers[0].playing).toBe(true);
  });

  it("keeps the player in other browsers", async () => {
    open(CHROME);
    const engine = await pausedSong();
    leaveAndReturn();
    await engine.resume();
    expect(mockPlayers).toHaveLength(1);
    expect(mockPlayers[0].playing).toBe(true);
  });
});

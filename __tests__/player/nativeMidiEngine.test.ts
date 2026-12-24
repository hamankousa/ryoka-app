jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { executionEnvironment: "standalone" },
}));

jest.mock("expo-file-system/legacy", () => ({
  getInfoAsync: jest.fn(async () => ({ exists: true, size: 2 * 1024 * 1024 })),
  readAsStringAsync: jest.fn(async () => ""),
}));

import { parseMidi, writeMidi } from "midi-file";

import type { RyokaMidiLoadOptions, RyokaMidiStatus } from "../../modules/ryoka-midi";
import { base64ToBytes } from "../../src/features/player/midiRender";
import { MIDI_BROKEN_MESSAGE, MIDI_TOO_LARGE_MESSAGE } from "../../src/features/player/midiSafety";
import { NATIVE_MIDI_UNSUPPORTED_MESSAGE, createNativeMidiEngine } from "../../src/features/player/nativeMidiEngine";

type AnyEvent = Record<string, unknown> & { type: string };

/** 4 beats at 120 bpm = 2 seconds: a tune on channel 1 and a bass drum on channel 10. */
function songBytes() {
  return new Uint8Array(
    writeMidi({
      header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
      tracks: [
        [
          { deltaTime: 0, meta: true, type: "setTempo", microsecondsPerBeat: 500_000 },
          { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 },
          { deltaTime: 1920, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
          { deltaTime: 0, meta: true, type: "endOfTrack" },
        ],
        [
          { deltaTime: 0, type: "noteOn", channel: 9, noteNumber: 36, velocity: 90 },
          { deltaTime: 240, type: "noteOff", channel: 9, noteNumber: 36, velocity: 0 },
          { deltaTime: 1680, meta: true, type: "endOfTrack" },
        ],
      ],
    } as Parameters<typeof writeMidi>[0]),
  );
}

/** The same tune with its bars written, so that chords can be worked out. */
function songWithMeter() {
  return new Uint8Array(
    writeMidi({
      header: { format: 1, numTracks: 1, ticksPerBeat: 480 },
      tracks: [
        [
          { deltaTime: 0, meta: true, type: "timeSignature", numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 },
          { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 90 },
          { deltaTime: 1920, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
          { deltaTime: 0, meta: true, type: "endOfTrack" },
        ],
      ],
    } as Parameters<typeof writeMidi>[0]),
  );
}

function createBridge() {
  let statusListener: ((status: RyokaMidiStatus) => void) | undefined;
  const status: RyokaMidiStatus = { isLoaded: true, isPlaying: true, positionMs: 0, durationMs: 2000, ended: false };
  const bridge = {
    load: jest.fn(async (_options: RyokaMidiLoadOptions) => status),
    pause: jest.fn(async () => status),
    resume: jest.fn(async () => status),
    stop: jest.fn(async () => status),
    seek: jest.fn(async (_positionMs: number) => status),
    setLoop: jest.fn(async (_loop: boolean) => status),
    getStatus: jest.fn(async () => status),
    unload: jest.fn(async () => status),
    setNowPlaying: jest.fn(async (_title: string, _artist: string) => {}),
    addListener: jest.fn((_name: "onStatus", listener: (next: RyokaMidiStatus) => void) => {
      statusListener = listener;
      return { remove: () => {} };
    }),
  };
  return {
    bridge,
    emitStatus: (patch: Partial<RyokaMidiStatus>) => statusListener?.({ ...status, ...patch }),
    /** The MIDI file handed to the player by the n-th load (default: the latest). */
    loadedMidi(index = bridge.load.mock.calls.length - 1) {
      const options = bridge.load.mock.calls[index][0];
      const events = (parseMidi(base64ToBytes(options.midiBase64)).tracks as unknown as AnyEvent[][]).flat();
      return { options, events };
    },
  };
}

function setup() {
  const fake = createBridge();
  let now = 1_000_000;
  const readBytes = jest.fn(async (_uri: string) => songBytes());
  const engine = createNativeMidiEngine({ bridge: fake.bridge, readBytes, nowMs: () => now });
  return {
    ...fake,
    engine,
    readBytes,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("native MIDI engine", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it("is unsupported without the native module", async () => {
    const engine = createNativeMidiEngine({ bridge: null });

    expect(engine.isSupported()).toBe(false);
    await expect(engine.play("https://example.com/a.midi")).rejects.toThrow(NATIVE_MIDI_UNSUPPORTED_MESSAGE);
  });

  it("hands the song's name to the player for the background-playback notification", async () => {
    const { engine, bridge } = setup();

    await engine.play("https://example.com/a.midi", { title: "都ぞ弥生", artist: "明治四十五年寮歌" });

    expect(bridge.setNowPlaying).toHaveBeenCalledWith("都ぞ弥生", "明治四十五年寮歌");
  });

  it("loads the rendered song into the player and reports notes, length and drums", async () => {
    const { engine, bridge, loadedMidi } = setup();

    await engine.play("https://example.com/a.midi");

    expect(bridge.load).toHaveBeenCalledTimes(1);
    expect(loadedMidi().options).toMatchObject({ positionMs: 0, loop: false, autoPlay: true });
    // songs start with the piano voice, and the drum stays on the percussion channel
    expect(loadedMidi().events).toContainEqual(expect.objectContaining({ type: "programChange", programNumber: 0 }));
    const snapshot = engine.getSnapshot();
    expect(snapshot).toMatchObject({ isPlaying: true, uri: "https://example.com/a.midi", positionSec: 0 });
    expect(snapshot.durationSec).toBeCloseTo(2, 5);
    expect(snapshot.hasDrums).toBe(true);
    expect(snapshot.midiNotes).toEqual([{ noteNumber: 60, startSec: 0, endSec: 2 }]);
    expect(snapshot.midiHarmony).toMatchObject({ fifths: expect.any(Number), chords: expect.any(Array) });
  });

  it("lets go of the previous song's notes as soon as another song is asked for", async () => {
    const { engine, readBytes } = setup();
    await engine.play("https://example.com/a.midi");
    expect(engine.getSnapshot().midiNotes).toHaveLength(1);

    let arrive: () => void = () => {};
    readBytes.mockImplementationOnce(
      () =>
        new Promise<ReturnType<typeof songBytes>>((resolve) => {
          arrive = () => resolve(songBytes());
        }),
    );
    const playing = engine.play("https://example.com/b.midi");
    await Promise.resolve();

    // while the next song downloads (and if it never arrives), the screen must not show the old one
    expect(engine.getSnapshot().midiNotes).toBeUndefined();
    expect(engine.getSnapshot().midiHarmony).toBeUndefined();
    arrive();
    await playing;
    expect(engine.getSnapshot().midiNotes).toHaveLength(1);
  });

  it("advances the position with the clock, faster at a higher tempo", async () => {
    const { engine, advance } = setup();
    await engine.play("https://example.com/a.midi");

    advance(500);
    jest.advanceTimersByTime(40);
    expect(engine.getSnapshot().positionSec).toBeCloseTo(0.5, 2);

    await engine.setTempo(2);
    advance(250);
    jest.advanceTimersByTime(40);
    expect(engine.getSnapshot().positionSec).toBeCloseTo(1, 2);
  });

  it("reloads at the same place in the song when the tempo changes", async () => {
    const { engine, bridge, advance, loadedMidi } = setup();
    await engine.play("https://example.com/a.midi");
    advance(1000);

    await engine.setTempo(2);

    expect(bridge.load).toHaveBeenCalledTimes(2);
    // 1 second into the song is 0.5 seconds into the twice-as-fast file
    expect(loadedMidi().options.positionMs).toBeCloseTo(500, 0);
    expect(loadedMidi().options.autoPlay).toBe(true);
    expect(loadedMidi().events.find((event) => event.type === "setTempo")?.microsecondsPerBeat).toBe(250_000);
    expect(engine.getSnapshot().tempoRate).toBe(2);
  });

  it("re-renders for instrument, octave and drum changes, and keeps a paused song paused", async () => {
    const { engine, bridge, loadedMidi } = setup();
    await engine.play("https://example.com/a.midi");
    await engine.pause();

    await engine.setTimbre("triangle");
    expect(loadedMidi().events).toContainEqual(expect.objectContaining({ type: "programChange", programNumber: 73 }));
    expect(loadedMidi().options.autoPlay).toBe(false);

    await engine.setOctaveShift(1);
    expect(loadedMidi().events).toContainEqual(expect.objectContaining({ type: "noteOn", noteNumber: 72 }));

    await engine.setDrumMode("off");
    expect(loadedMidi().events.some((event) => event.channel === 9)).toBe(false);
    expect(bridge.load).toHaveBeenCalledTimes(4);
  });

  it("does not reload when a setting is set to the value it already has", async () => {
    const { engine, bridge } = setup();
    await engine.play("https://example.com/a.midi");

    await engine.setTempo(1);
    await engine.setTimbre("piano");
    await engine.setOctaveShift(0);
    await engine.setDrumMode("taiko");
    await engine.setLoopEnabled(false);

    expect(bridge.load).toHaveBeenCalledTimes(1);
    expect(bridge.setLoop).not.toHaveBeenCalled();
  });

  it("merges quick successive changes into one reload with the latest settings", async () => {
    const { engine, bridge, loadedMidi } = setup();
    await engine.play("https://example.com/a.midi");

    await Promise.all([engine.setTempo(1.25), engine.setTempo(1.5), engine.setTimbre("piano")]);

    expect(bridge.load).toHaveBeenCalledTimes(2);
    expect(loadedMidi().events).toContainEqual(expect.objectContaining({ type: "programChange", programNumber: 0 }));
    expect(loadedMidi().events.find((event) => event.type === "setTempo")?.microsecondsPerBeat).toBe(333_333);
  });

  it("pauses, resumes and seeks in the player's own (tempo-scaled) time", async () => {
    const { engine, bridge, advance } = setup();
    await engine.play("https://example.com/a.midi");
    await engine.setTempo(2);
    advance(250);

    await engine.pause();
    expect(bridge.pause).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false });
    expect(engine.getSnapshot().positionSec).toBeCloseTo(0.5, 2);

    await engine.seek(1.5);
    expect(bridge.seek).toHaveBeenLastCalledWith(750);
    expect(engine.getSnapshot().positionSec).toBe(1.5);

    await engine.resume();
    expect(bridge.resume).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().isPlaying).toBe(true);
  });

  it("finishes when the player reports the end", async () => {
    const { engine, emitStatus, advance } = setup();
    await engine.play("https://example.com/a.midi");
    advance(1900);

    emitStatus({ isPlaying: false, ended: true, positionMs: 2000 });

    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 2 });
  });

  it("finishes when the player stops at the end before it reports the end", async () => {
    const { engine, emitStatus, advance } = setup();
    let updates = 0;
    engine.subscribe(() => {
      updates += 1;
    });
    await engine.play("https://example.com/a.midi");
    advance(1950);

    emitStatus({ isPlaying: false, ended: false, positionMs: 1990 });
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 2 });

    // the late "ended" changes nothing more
    const updatesAtTheEnd = updates;
    emitStatus({ isPlaying: false, ended: true, positionMs: 2000 });
    expect(updates).toBe(updatesAtTheEnd);
  });

  it("does not finish when the system pauses a looping song at its end", async () => {
    const { engine, emitStatus, advance } = setup();
    await engine.setLoopEnabled(true);
    await engine.play("https://example.com/a.midi");
    advance(1950);

    emitStatus({ isPlaying: false, ended: false, positionMs: 1990 });

    expect(engine.getSnapshot().isPlaying).toBe(false);
    expect(engine.getSnapshot().positionSec).toBeCloseTo(1.99, 2);
  });

  it("starts over when resumed after the end", async () => {
    const { engine, emitStatus } = setup();
    await engine.play("https://example.com/a.midi");
    emitStatus({ isPlaying: false, ended: true, positionMs: 2000 });

    await engine.resume();

    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, positionSec: 0 });
  });

  it("follows pauses and resumes made by the system (app in background, phone call)", async () => {
    const { engine, emitStatus } = setup();
    await engine.play("https://example.com/a.midi");

    emitStatus({ isPlaying: false, positionMs: 800 });
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false });
    expect(engine.getSnapshot().positionSec).toBeCloseTo(0.8, 5);

    emitStatus({ isPlaying: true, positionMs: 800 });
    expect(engine.getSnapshot().isPlaying).toBe(true);
  });

  it("corrects the estimated position when it drifts from the player's", async () => {
    const { engine, bridge, advance } = setup();
    await engine.play("https://example.com/a.midi");
    bridge.getStatus.mockResolvedValue({
      isLoaded: true,
      isPlaying: true,
      positionMs: 300,
      durationMs: 2000,
      ended: false,
    });

    advance(1000);
    await jest.advanceTimersByTimeAsync(8 * 25 + 8);

    expect(bridge.getStatus).toHaveBeenCalled();
    expect(engine.getSnapshot().positionSec).toBeCloseTo(0.3, 1);
  });

  it("does not trust the player's position right after a seek", async () => {
    const { engine, bridge, advance } = setup();
    await engine.play("https://example.com/a.midi");
    advance(1000);
    await engine.seek(1.5);
    // the player still answers with the place it was at before the seek
    bridge.getStatus.mockResolvedValue({
      isLoaded: true,
      isPlaying: true,
      positionMs: 100,
      durationMs: 2000,
      ended: false,
    });

    advance(200);
    await jest.advanceTimersByTimeAsync(8 * 25 + 8);

    expect(bridge.getStatus).toHaveBeenCalled();
    expect(engine.getSnapshot().positionSec).toBeCloseTo(1.7, 1);
  });

  it("pauses the playing song as soon as another one is asked for", async () => {
    const { engine, bridge } = setup();
    await engine.play("https://example.com/a.midi");

    await engine.play("https://example.com/b.midi");

    expect(bridge.pause).toHaveBeenCalledTimes(1);
    expect(bridge.pause.mock.invocationCallOrder[0]).toBeLessThan(bridge.load.mock.invocationCallOrder[1]);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, uri: "https://example.com/b.midi" });
  });

  it("reports a playback error from the player", async () => {
    const { engine, emitStatus } = setup();
    await engine.play("https://example.com/a.midi");

    emitStatus({ isLoaded: false, isPlaying: false, error: "MediaPlayer error 1 (-1004)" });

    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, error: "MediaPlayer error 1 (-1004)" });
  });

  it("stops and rewinds", async () => {
    const { engine, bridge } = setup();
    await engine.play("https://example.com/a.midi");

    await engine.stop();

    expect(bridge.stop).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 0 });
  });

  it("ignores a song that finished downloading after another one was asked for", async () => {
    const fake = createBridge();
    let releaseFirst: (bytes: Uint8Array) => void = () => {};
    const readBytes = jest
      .fn<Promise<Uint8Array>, [string]>()
      .mockImplementationOnce(() => new Promise((resolve) => (releaseFirst = resolve)))
      .mockImplementation(async () => songBytes());
    const engine = createNativeMidiEngine({ bridge: fake.bridge, readBytes });

    const first = engine.play("https://example.com/slow.midi");
    await engine.play("https://example.com/fast.midi");
    releaseFirst(songBytes());
    await first;

    expect(fake.bridge.load).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().uri).toBe("https://example.com/fast.midi");
  });

  it("does not download the same song again when it is replayed", async () => {
    const { engine, readBytes } = setup();

    await engine.play("https://example.com/a.midi");
    await engine.play("https://example.com/a.midi");

    expect(readBytes).toHaveBeenCalledTimes(1);
  });

  it("ends up paused after pause, play, pause tapped quickly (the player has not answered yet)", async () => {
    const { engine, bridge } = setup();
    await engine.play("https://example.com/a.midi");

    const taps = [engine.pause()];
    expect(engine.getSnapshot().isPlaying).toBe(false);
    taps.push(engine.resume());
    // already "playing", so the next tap pauses instead of asking for a second resume
    expect(engine.getSnapshot().isPlaying).toBe(true);
    taps.push(engine.pause());
    await Promise.all(taps);

    expect(bridge.resume).toHaveBeenCalledTimes(1);
    expect(bridge.pause).toHaveBeenCalledTimes(2);
    const order = (fn: jest.Mock, index: number) => fn.mock.invocationCallOrder[index];
    expect(order(bridge.resume, 0)).toBeLessThan(order(bridge.pause, 1));
    expect(engine.getSnapshot().isPlaying).toBe(false);
  });

  it("does not resume twice, and ignores the player's reports while a pause is on its way", async () => {
    const { engine, bridge, emitStatus } = setup();
    await engine.play("https://example.com/a.midi");
    let finishPause: () => void = () => {};
    bridge.pause.mockImplementationOnce(
      () => new Promise((resolve) => (finishPause = () => resolve({ isLoaded: true, isPlaying: false, positionMs: 0, durationMs: 2000, ended: false }))),
    );

    const pausing = engine.pause();
    await Promise.resolve();
    // a report sent before the pause arrives late: still "playing"
    emitStatus({ isPlaying: true, positionMs: 300 });
    expect(engine.getSnapshot().isPlaying).toBe(false);
    finishPause();
    await pausing;

    await Promise.all([engine.resume(), engine.resume()]);
    expect(bridge.resume).toHaveBeenCalledTimes(1);
  });

  it("lets the player free the song when another kind of playback takes over", async () => {
    const { engine, bridge, readBytes } = setup();
    await engine.play("https://example.com/a.midi");

    await engine.unload();
    expect(bridge.unload).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().isPlaying).toBe(false);

    // nothing left to resume; playing the song again loads it again
    await engine.resume();
    expect(bridge.resume).not.toHaveBeenCalled();
    await engine.play("https://example.com/a.midi");
    expect(readBytes).toHaveBeenCalledTimes(2);
    expect(bridge.load).toHaveBeenCalledTimes(2);
  });

  it("tells the whole player the position a few times a second, the pitch guide at every tick", async () => {
    const { engine, advance } = setup();
    await engine.play("https://example.com/a.midi");
    let updates = 0;
    let positions = 0;
    engine.subscribe(() => {
      updates += 1;
    });
    engine.subscribePosition(() => {
      positions += 1;
    });
    updates = 0;

    for (let tick = 0; tick < 125; tick += 1) {
      advance(8);
      jest.advanceTimersByTime(8);
    }

    expect(updates).toBeGreaterThanOrEqual(10);
    expect(updates).toBeLessThanOrEqual(15);
    expect(positions).toBeGreaterThanOrEqual(50);
  });

  it("refuses a broken song file with a message for the reader", async () => {
    const fake = createBridge();
    const engine = createNativeMidiEngine({
      bridge: fake.bridge,
      readBytes: async () => new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 1, 1, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 9, 0x8f, 0xff, 0xff, 0xff, 0x7f, 0x90, 60, 90, 0]),
    });

    await expect(engine.play("https://example.com/a.midi")).rejects.toThrow(MIDI_BROKEN_MESSAGE);
    expect(fake.bridge.load).not.toHaveBeenCalled();
  });

  it("does not read a saved song file that is far too big", async () => {
    const fake = createBridge();
    const engine = createNativeMidiEngine({ bridge: fake.bridge });
    const fileSystem = require("expo-file-system/legacy") as { readAsStringAsync: jest.Mock };

    await expect(engine.play("file:///data/songs/a.midi")).rejects.toThrow(MIDI_TOO_LARGE_MESSAGE);
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it("adds the estimated chords to the song when asked, at the same place, and takes them out again", async () => {
    const { engine, readBytes, bridge, loadedMidi, advance } = setup();
    readBytes.mockResolvedValue(songWithMeter());
    const channels = () => new Set(loadedMidi().events.filter((event) => event.type === "noteOn").map((event) => event.channel));
    await engine.play("https://example.com/a.midi");
    expect(channels().size).toBe(1);

    advance(1000);
    await engine.setChordsEnabled(true);
    expect(bridge.load).toHaveBeenCalledTimes(2);
    expect(loadedMidi().options.positionMs).toBeCloseTo(1000, -1);
    expect(channels().size).toBe(2);
    // the bars on screen stay those of the melody
    expect(engine.getSnapshot()).toMatchObject({ chordsEnabled: true, midiNotes: [expect.anything()] });

    await engine.setChordsEnabled(false);
    expect(channels().size).toBe(1);
  });

  it("gives the chords an instrument of their own", async () => {
    const { bridge, engine, readBytes, loadedMidi } = setup();
    readBytes.mockResolvedValue(songWithMeter());
    await engine.play("https://example.com/a.midi");
    const loads = bridge.load.mock.calls.length;
    await engine.setChordVoice("guitar");
    // nothing sounds of it yet
    expect(bridge.load.mock.calls.length).toBe(loads);
    await engine.setChordsEnabled(true);
    const programs = () =>
      loadedMidi().events.flatMap((event) => (event.type === "programChange" ? [event.programNumber] : []));
    expect(programs()).toEqual([0, 25]);
    await engine.setChordVoice("melody");
    expect(programs()).toEqual([0, 0]);
    expect(engine.getSnapshot()).toMatchObject({ chordsEnabled: true, chordVoice: "melody" });
  });

  it("does not load a song without estimated chords again", async () => {
    const { engine, bridge } = setup();
    await engine.play("https://example.com/a.midi");
    await engine.setChordsEnabled(true);
    expect(bridge.load).toHaveBeenCalledTimes(1);
  });
});

jest.mock("../../src/features/player/webPlaybackSession", () => ({
  prepareWebPlaybackSession: jest.fn(async () => {}),
}));

import { writeMidi } from "midi-file";

import { WEB_MIDI_IDLE_SUSPEND_MS, WebMidiEngine } from "../../src/features/player/webMidiEngine";
import { MIDI_BROKEN_MESSAGE } from "../../src/features/player/midiSafety";

class FakeParam {
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
  cancelScheduledValues() {}
}

type FakeVoice = { frequency: FakeParam; start: jest.Mock; stop: jest.Mock; onended: (() => void) | null };

class FakeAudioContext {
  static created: FakeAudioContext[] = [];
  currentTime = 0;
  state: "running" | "suspended" | "closed" = "running";
  destination = {};
  sampleRate = 8000;
  voices: FakeVoice[] = [];
  resume = jest.fn(async () => {
    this.state = "running";
  });
  suspend = jest.fn(async () => {
    this.state = "suspended";
  });

  constructor() {
    FakeAudioContext.created.push(this);
  }

  createOscillator() {
    const voice = { type: "", frequency: new FakeParam(), connect() {}, disconnect() {}, start: jest.fn(), stop: jest.fn(), onended: null };
    this.voices.push(voice);
    return voice;
  }

  createGain() {
    return { gain: new FakeParam(), connect() {}, disconnect() {} };
  }

  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }

  createBufferSource() {
    return { buffer: null, connect() {}, disconnect() {}, start() {}, stop() {}, onended: null };
  }

  createBiquadFilter() {
    return { type: "", frequency: new FakeParam(), Q: new FakeParam(), connect() {}, disconnect() {} };
  }
}

/** A song of `notes` notes, one per second at 120 bpm (480 ticks per beat). */
function songBytes(notes: number, noteNumber = 60, withMeter = false) {
  const track: unknown[] = [{ deltaTime: 0, meta: true, type: "setTempo", microsecondsPerBeat: 500_000 }];
  if (withMeter) {
    // with its bars written, chords can be worked out for it
    track.push({ deltaTime: 0, meta: true, type: "timeSignature", numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 });
  }
  for (let index = 0; index < notes; index += 1) {
    track.push({ deltaTime: 0, type: "noteOn", channel: 0, noteNumber, velocity: 90 });
    track.push({ deltaTime: 960, type: "noteOff", channel: 0, noteNumber, velocity: 0 });
  }
  track.push({ deltaTime: 0, meta: true, type: "endOfTrack" });
  return new Uint8Array(
    writeMidi({ header: { format: 1, numTracks: 1, ticksPerBeat: 480 }, tracks: [track] } as Parameters<typeof writeMidi>[0]),
  );
}

function okResponse(bytes: Uint8Array) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

type PendingFetch = { uri: string; signal?: AbortSignal; resolve: (response: unknown) => void; reject: (error: unknown) => void };

function installFetch() {
  const pending: PendingFetch[] = [];
  global.fetch = jest.fn(
    (uri: string, init?: { signal?: AbortSignal }) =>
      new Promise((resolve, reject) => {
        const entry = { uri, signal: init?.signal, resolve, reject };
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        pending.push(entry);
      }),
  ) as unknown as typeof fetch;
  return pending;
}

const flush = async () => {
  for (let step = 0; step < 10; step += 1) {
    await Promise.resolve();
  }
};

describe("WebMidiEngine", () => {
  const originalFetch = global.fetch;
  const browser = globalThis as unknown as { AudioContext?: unknown };
  const originalAudioContext = browser.AudioContext;

  beforeEach(() => {
    jest.useFakeTimers();
    FakeAudioContext.created = [];
    browser.AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    global.fetch = originalFetch;
    browser.AudioContext = originalAudioContext;
  });

  it("drops a song that is still loading when another is asked for, so the two never sound together", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();

    const first = engine.play("https://example.com/slow.midi");
    await flush();
    const second = engine.play("https://example.com/fast.midi");
    await flush();

    // the first download was cancelled
    expect(pending[0].signal?.aborted).toBe(true);
    pending[1].resolve(okResponse(songBytes(2, 72)));
    await second;
    // a late answer for the first one changes nothing (and is not reported as a failure)
    pending[0].resolve(okResponse(songBytes(3, 48)));
    await first;

    const context = FakeAudioContext.created[0];
    expect(context.voices).toHaveLength(2);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, uri: "https://example.com/fast.midi", error: undefined });
    expect(engine.getSnapshot().midiNotes?.every((note) => note.noteNumber === 72)).toBe(true);
  });

  it("starts nothing when stopped while the song loads", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();

    const playing = engine.play("https://example.com/a.midi");
    await flush();
    await engine.stop();
    pending[0].resolve(okResponse(songBytes(2)));
    await playing;

    expect(FakeAudioContext.created[0].voices).toHaveLength(0);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, error: undefined });
  });

  it("does not resume the previous song while the next one loads", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    const first = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(2)));
    await first;
    await engine.pause();
    const context = FakeAudioContext.created[0];
    const voicesBefore = context.voices.length;

    void engine.play("https://example.com/b.midi");
    await engine.resume();

    expect(context.voices).toHaveLength(voicesBefore);
    expect(engine.getSnapshot().isPlaying).toBe(false);
  });

  it("can try again after a failed load", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();

    const failing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve({ ok: false, status: 503, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(failing).rejects.toThrow("HTTP 503");
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, error: "HTTP 503" });

    const retry = engine.play("https://example.com/a.midi");
    await flush();
    pending[1].resolve(okResponse(songBytes(2)));
    await retry;

    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, error: undefined });
  });

  it("explains a broken file in Japanese", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();

    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0xff, 0xff, 0xff, 0xff])));

    await expect(playing).rejects.toThrow(MIDI_BROKEN_MESSAGE);
    expect(engine.getSnapshot().error).toBe(MIDI_BROKEN_MESSAGE);
  });

  it("ends a song on time also when it is longer than setTimeout can wait", () => {
    const engine = new WebMidiEngine();
    const done = jest.fn();
    const maxDelay = 2_147_483_647;

    (engine as unknown as { setLongTimer(delayMs: number, callback: () => void): void }).setLongTimer(maxDelay + 5000, done);

    jest.advanceTimersByTime(maxDelay);
    expect(done).not.toHaveBeenCalled();
    jest.advanceTimersByTime(5000);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("tells the whole player the position a few times a second, the pitch guide at every frame", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(10)));
    await playing;

    let updates = 0;
    let positions = 0;
    engine.subscribe(() => {
      updates += 1;
    });
    engine.subscribePosition(() => {
      positions += 1;
    });
    updates = 0;
    const context = FakeAudioContext.created[0];
    for (let frame = 1; frame <= 60; frame += 1) {
      context.currentTime = frame / 60;
      jest.advanceTimersByTime(1000 / 60);
    }

    expect(updates).toBeGreaterThanOrEqual(10);
    expect(updates).toBeLessThanOrEqual(15);
    expect(positions).toBeGreaterThanOrEqual(50);
  });

  /** A context whose resume() and suspend() answer only when the test says so. */
  function holdContextCalls(context: FakeAudioContext) {
    const resumes: Array<() => void> = [];
    const suspends: Array<() => void> = [];
    context.resume = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resumes.push(() => {
            context.state = "running";
            resolve();
          });
        }),
    );
    context.suspend = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          suspends.push(() => {
            context.state = "suspended";
            resolve();
          });
        }),
    );
    return { resumes, suspends };
  }

  async function playingEngine() {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(100)));
    await playing;
    return { engine, context: FakeAudioContext.created[0] };
  }

  it("stays stopped when stopped while the audio device wakes up for resume (e.g. the sung track chosen)", async () => {
    const { engine, context } = await playingEngine();
    await engine.pause();
    context.state = "suspended";
    const held = holdContextCalls(context);
    const voicesBefore = context.voices.length;

    const resuming = engine.resume();
    await flush();
    await engine.stop();
    held.resumes.forEach((answer) => answer());
    await resuming;

    expect(context.voices).toHaveLength(voicesBefore);
    expect(engine.getSnapshot().isPlaying).toBe(false);
  });

  it("stays paused when paused while the audio device wakes up for resume", async () => {
    const { engine, context } = await playingEngine();
    await engine.pause();
    context.state = "suspended";
    const held = holdContextCalls(context);
    const voicesBefore = context.voices.length;

    const resuming = engine.resume();
    await flush();
    await engine.pause();
    held.resumes.forEach((answer) => answer());
    await resuming;

    expect(context.voices).toHaveLength(voicesBefore);
    expect(engine.getSnapshot().isPlaying).toBe(false);
  });

  it("wakes the audio device also when its rest was asked for but has not happened yet", async () => {
    const { engine, context } = await playingEngine();
    await engine.pause();
    const held = holdContextCalls(context);
    jest.advanceTimersByTime(WEB_MIDI_IDLE_SUSPEND_MS);
    expect(context.suspend).toHaveBeenCalledTimes(1);
    // the rest is on its way: the context still says "running"
    expect(context.state).toBe("running");

    const resuming = engine.resume();
    await flush();
    held.suspends.forEach((answer) => answer());
    held.resumes.forEach((answer) => answer());
    await resuming;

    expect(context.resume).toHaveBeenCalled();
    expect(context.state).toBe("running");
    expect(engine.getSnapshot().isPlaying).toBe(true);
  });

  it("lets the audio device rest while paused, and wakes it on play", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(100)));
    await playing;
    const context = FakeAudioContext.created[0];

    await engine.pause();
    jest.advanceTimersByTime(WEB_MIDI_IDLE_SUSPEND_MS - 1000);
    expect(context.suspend).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(context.state).toBe("suspended");

    await engine.resume();
    expect(context.resume).toHaveBeenCalled();
    expect(engine.getSnapshot().isPlaying).toBe(true);
    // playing again: no rest while it plays
    jest.advanceTimersByTime(WEB_MIDI_IDLE_SUSPEND_MS * 2);
    expect(context.suspend).toHaveBeenCalledTimes(1);
  });

  it("plays the estimated chords under the melody when asked, from the place the song has reached", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(4, 60, true)));
    await playing;
    const context = FakeAudioContext.created[0];
    // the chords are on screen but silent until asked for
    expect(engine.getSnapshot().midiHarmony?.chords.length).toBeGreaterThan(0);
    expect(context.voices).toHaveLength(4);

    context.currentTime = 1.5;
    await engine.setChordsEnabled(true);
    const added = context.voices.slice(4);
    // three notes of the melody are left, and the chord sounds with them
    expect(added.length).toBeGreaterThan(3 + 3);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, chordsEnabled: true });
    expect(engine.getSnapshot().positionSec).toBeCloseTo(1.48, 1);
    expect(engine.getSnapshot().midiNotes).toHaveLength(4);

    const before = context.voices.length;
    await engine.setChordsEnabled(false);
    expect(context.voices.length - before).toBe(3);
  });

  it("leaves a song without estimated chords alone", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(2)));
    await playing;
    await engine.setChordsEnabled(true);
    expect(FakeAudioContext.created[0].voices).toHaveLength(2);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, chordsEnabled: true });
  });
});

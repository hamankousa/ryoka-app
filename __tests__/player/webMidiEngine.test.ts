jest.mock("../../src/features/player/webPlaybackSession", () => ({
  prepareWebPlaybackSession: jest.fn(async () => {}),
}));

import { writeMidi } from "midi-file";

import { WEB_AUDIO_ASLEEP_MESSAGE, WEB_MIDI_IDLE_SUSPEND_MS, WebMidiEngine } from "../../src/features/player/webMidiEngine";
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
  /** What the next ones do when they are asked to start. */
  static startsAsleep = false;
  onstatechange: (() => void) | null = null;
  /** The clock stands still although the state says "running" (seen on iPhone). */
  stuck = false;
  private heldSec = 0;
  private heldAtMs = Date.now();
  private current: "running" | "suspended" | "interrupted" | "closed" = FakeAudioContext.startsAsleep ? "suspended" : "running";
  destination = {};
  sampleRate = 8000;
  voices: FakeVoice[] = [];
  /** Sounds played from a buffer: the strings of the guitar (and the noise of the drum). */
  samples: Array<{ buffer: unknown; start: jest.Mock; stop: jest.Mock }> = [];
  waves: unknown[] = [];
  resume = jest.fn(async () => {
    this.state = "running";
  });
  suspend = jest.fn(async () => {
    this.state = "suspended";
  });
  close = jest.fn(async () => {
    this.state = "closed";
  });

  /** Runs with the (faked) time, as the clock of a real one does while it sounds. */
  get currentTime() {
    return this.current === "running" && !this.stuck ? this.heldSec + (Date.now() - this.heldAtMs) / 1000 : this.heldSec;
  }

  set currentTime(sec: number) {
    this.heldSec = sec;
    this.heldAtMs = Date.now();
  }

  get state() {
    return this.current;
  }

  set state(state: "running" | "suspended" | "interrupted" | "closed") {
    this.currentTime = this.currentTime;
    this.current = state;
    this.onstatechange?.();
  }

  /** As iOS does when another app takes the sound. */
  freeze() {
    this.currentTime = this.currentTime;
    this.stuck = true;
  }

  constructor() {
    FakeAudioContext.created.push(this);
  }

  createOscillator() {
    const voice = { type: "", setPeriodicWave: (wave: unknown) => this.waves.push(wave), frequency: new FakeParam(), connect() {}, disconnect() {}, start: jest.fn(), stop: jest.fn(), onended: null };
    this.voices.push(voice);
    return voice;
  }

  createPeriodicWave() {
    return {};
  }

  createGain() {
    return { gain: new FakeParam(), connect() {}, disconnect() {} };
  }

  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }

  createBufferSource() {
    const sample = { buffer: null, connect() {}, disconnect() {}, start: jest.fn(), stop: jest.fn(), onended: null };
    this.samples.push(sample);
    return sample;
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
    FakeAudioContext.startsAsleep = false;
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

  it("plays the chords with a voice of their own: strings one after another for the guitar", async () => {
    const pending = installFetch();
    const engine = new WebMidiEngine();
    await engine.setChordVoice("guitar");
    await engine.setChordsEnabled(true);
    const playing = engine.play("https://example.com/a.midi");
    await flush();
    pending[0].resolve(okResponse(songBytes(4, 60, true)));
    await playing;
    const context = FakeAudioContext.created[0];
    // the tune keeps its own voice
    expect(context.voices).toHaveLength(4);
    const strum = engine.getSnapshot().midiHarmony!.strummed;
    expect(context.samples).toHaveLength(strum.length);
    const starts = context.samples.slice(0, 4).map((sample) => sample.start.mock.calls[0][0] as number);
    expect(new Set(starts).size).toBe(4);
    expect(starts[3] - starts[0]).toBeLessThan(0.15);
    // one sound for each pitch, made once
    expect(new Set(context.samples.map((sample) => sample.buffer)).size).toBe(new Set(strum.map((note) => note.noteNumber)).size);

    await engine.setChordVoice("organ");
    expect(context.waves.length).toBeGreaterThan(2);
    expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, chordVoice: "organ", timbre: "triangle" });
    const before = context.voices.length;
    await engine.setChordsEnabled(false);
    await engine.setChordVoice("piano");
    // silent chords: nothing starts again for a change of their voice
    expect(context.voices.length - before).toBe(4);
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

  describe("on iPhone, after another app was in front", () => {
    const page = globalThis as unknown as { document?: unknown; navigator?: unknown };
    const original = { document: Object.getOwnPropertyDescriptor(globalThis, "document"), navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator") };
    const IPHONE =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
    const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
    let listeners: Array<() => void> = [];
    let activation = { isActive: true };

    function open(userAgent: string) {
      listeners = [];
      activation = { isActive: true };
      const fakeDocument = {
        visibilityState: "visible",
        addEventListener: (type: string, listener: () => void) => type === "visibilitychange" && listeners.push(listener),
        removeEventListener: () => undefined,
      };
      Object.defineProperty(globalThis, "document", { value: fakeDocument, configurable: true, writable: true });
      Object.defineProperty(globalThis, "navigator", { value: { userAgent, userActivation: activation }, configurable: true, writable: true });
    }

    function show(visible: boolean) {
      (page.document as { visibilityState: string }).visibilityState = visible ? "visible" : "hidden";
      listeners.forEach((listener) => listener());
    }

    /** Lets time pass in small steps, so that waits inside waits are answered too. */
    async function pass(ms: number) {
      for (let done = 0; done < ms; done += 50) {
        jest.advanceTimersByTime(50);
        await flush();
      }
    }

    afterEach(() => {
      for (const name of ["document", "navigator"] as const) {
        const before = original[name];
        if (before) {
          Object.defineProperty(globalThis, name, before);
        } else {
          Reflect.deleteProperty(globalThis, name);
        }
      }
    });

    it("takes a new audio device at the next tap: the old one may say it runs and stay silent", async () => {
      open(IPHONE);
      const { engine, context } = await playingEngine();
      await pass(3000);
      await engine.pause();
      show(false);
      await pass(5000);
      show(true);

      await engine.resume();

      expect(FakeAudioContext.created).toHaveLength(2);
      expect(context.close).toHaveBeenCalled();
      expect(FakeAudioContext.created[1].voices.length).toBeGreaterThan(0);
      expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, error: undefined });
      expect(engine.getSnapshot().positionSec).toBeCloseTo(3, 0);
    });

    it("keeps the device when nothing was tapped (the next song by itself): a new one could not start", async () => {
      open(IPHONE);
      const { engine } = await playingEngine();
      await engine.pause();
      show(false);
      show(true);
      activation.isActive = false;

      await engine.resume();

      expect(FakeAudioContext.created).toHaveLength(1);
      expect(engine.getSnapshot().isPlaying).toBe(true);
    });

    it("lets the device rest at once when the page goes away while nothing plays, but not a song that plays", async () => {
      open(CHROME);
      const { engine, context } = await playingEngine();
      show(false);
      expect(context.suspend).not.toHaveBeenCalled();
      show(true);
      await engine.pause();
      show(false);
      expect(context.suspend).toHaveBeenCalledTimes(1);
      show(true);
      // other browsers bring the same device back
      await engine.resume();
      expect(FakeAudioContext.created).toHaveLength(1);
      expect(context.state).toBe("running");
    });

    it("does not put the device to rest under a song that is still loading", async () => {
      open(IPHONE);
      const pending = installFetch();
      const engine = new WebMidiEngine();
      const playing = engine.play("https://example.com/a.midi");
      await flush();
      show(false);
      pending[0].resolve(okResponse(songBytes(10)));
      await playing;
      expect(FakeAudioContext.created[0].suspend).not.toHaveBeenCalled();
      expect(engine.getSnapshot().isPlaying).toBe(true);
    });

    it("rests and wakes the device of a song that plays when the page comes back, and goes on from the same place", async () => {
      open(IPHONE);
      const { engine, context } = await playingEngine();
      await pass(4000);
      show(false);
      context.state = "interrupted";
      await pass(10_000);
      show(true);
      await pass(1000);

      expect(context.suspend).toHaveBeenCalled();
      expect(context.resume).toHaveBeenCalled();
      expect(engine.getSnapshot().isPlaying).toBe(true);
      expect(engine.getSnapshot().positionSec).toBeGreaterThan(3.9);
      expect(engine.getSnapshot().positionSec).toBeLessThan(5.1);
    });

    it("shows a pause, not a song that plays, when the device does not come back; the next tap plays on", async () => {
      open(IPHONE);
      const { engine, context } = await playingEngine();
      await pass(4000);
      show(false);
      context.state = "interrupted";
      const held = holdContextCalls(context);
      show(true);
      await pass(5000);
      expect(held.resumes.length).toBeGreaterThan(0);
      expect(engine.getSnapshot().isPlaying).toBe(false);

      await engine.resume();
      expect(FakeAudioContext.created).toHaveLength(2);
      expect(engine.getSnapshot().isPlaying).toBe(true);
      expect(engine.getSnapshot().positionSec).toBeCloseTo(4, 0);
    });

    it("takes a new device also when the listener moves in a song that may be playing in silence", async () => {
      open(IPHONE);
      const { engine } = await playingEngine();
      await pass(2000);
      show(false);
      show(true);
      await pass(1000);
      expect(FakeAudioContext.created).toHaveLength(1);

      await engine.seek(30);
      expect(FakeAudioContext.created).toHaveLength(2);
      expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, positionSec: 30 });
    });

    it("stays paused when paused while the device comes back", async () => {
      open(IPHONE);
      const { engine, context } = await playingEngine();
      await pass(2000);
      show(false);
      show(true);
      await engine.pause();
      const voices = context.voices.length;
      await pass(3000);
      expect(engine.getSnapshot().isPlaying).toBe(false);
      expect(context.voices).toHaveLength(voices);
    });

    it("pauses when the clock of the device stands still, and does not take it for the end of the song", async () => {
      open(IPHONE);
      const { engine, context } = await playingEngine();
      await pass(4000);
      context.freeze();
      await pass(3000);
      expect(engine.getSnapshot().isPlaying).toBe(false);
      expect(engine.getSnapshot().positionSec).toBeCloseTo(4, 0);

      await engine.resume();
      expect(FakeAudioContext.created).toHaveLength(2);
      await pass(1000);
      expect(engine.getSnapshot().positionSec).toBeCloseTo(5, 0);
    });

    it("takes a new device when the old one never answers, instead of waiting for ever", async () => {
      open(CHROME);
      const { engine, context } = await playingEngine();
      await engine.pause();
      context.state = "suspended";
      holdContextCalls(context);

      const resuming = engine.resume();
      await pass(3000);
      await resuming;
      expect(FakeAudioContext.created).toHaveLength(2);
      expect(engine.getSnapshot().isPlaying).toBe(true);
    });

    it("says so when no device starts, and tries with a new one at the next tap", async () => {
      open(IPHONE);
      const { engine, context } = await playingEngine();
      await engine.pause();
      context.state = "interrupted";
      const never = () => new Promise<void>(() => undefined);
      context.resume = jest.fn(never);
      FakeAudioContext.startsAsleep = true;
      const create = browser.AudioContext as typeof FakeAudioContext;
      browser.AudioContext = class extends create {
        resume = jest.fn(never);
      };

      const resuming = engine.resume();
      await pass(5000);
      await resuming;
      expect(engine.getSnapshot()).toMatchObject({ isPlaying: false, error: WEB_AUDIO_ASLEEP_MESSAGE });

      FakeAudioContext.startsAsleep = false;
      browser.AudioContext = create;
      await engine.resume();
      expect(engine.getSnapshot()).toMatchObject({ isPlaying: true, error: undefined });
    });
  });

  it("does not end a song before its device has played it (the clock stood still for a while)", async () => {
    const { engine, context } = await playingEngine();
    context.currentTime = 0;
    jest.advanceTimersByTime(60_000);
    context.currentTime = 50;
    jest.advanceTimersByTime(45_000);
    expect(engine.getSnapshot().isPlaying).toBe(true);
    jest.advanceTimersByTime(10_000);
    expect(engine.getSnapshot().isPlaying).toBe(false);
    expect(engine.getSnapshot().positionSec).toBe(engine.getSnapshot().durationSec);
  });
});

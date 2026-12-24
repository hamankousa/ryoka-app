/**
 * The sound of a plucked steel string, worked out instead of recorded (Karplus-Strong): the
 * pluck goes round in a loop as long as one period, and loses its high tones a little each time.
 */

/** How long the string sounds until it is 60 dB down: low strings longer than high ones. */
const LOW_RING_SEC = 6;
const HIGH_RING_SEC = 4;
/** The tones around this pitch die away in about DAMPED_SEC: the bright start of the sound. */
const DAMPED_HZ = 2000;
const DAMPED_SEC = 0.55;
/** Where the string is plucked, as a part of its length from the bridge. */
const PLUCK_AT = 0.17;
/** How much of the pick itself is heard. */
const PICK_NOISE = 0.3;
const FADE_OUT_SEC = 0.15;
/** The body of the guitar: its air and its top answer to these tones. */
const BODY: Array<{ hz: number; q: number; level: number }> = [
  { hz: 105, q: 6, level: 0.5 },
  { hz: 215, q: 8, level: 0.4 },
];

/** The same "noise" every time, so that the same string always sounds the same. */
function noise(length: number) {
  let state = 20261224;
  return Float64Array.from({ length }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  });
}

function ringSec(frequency: number) {
  const octavesAboveLowE = Math.log2(frequency / 82.4);
  return Math.min(LOW_RING_SEC, Math.max(HIGH_RING_SEC / 2, LOW_RING_SEC - (octavesAboveLowE * (LOW_RING_SEC - HIGH_RING_SEC)) / 2));
}

/** A one-pole filter that takes DAMPED_HZ down by 60 dB in DAMPED_SEC, applied once each period. */
function dampingPole(frequency: number, sampleRate: number) {
  const angle = Math.min(1.5, (2 * Math.PI * DAMPED_HZ) / sampleRate);
  const k = (2 * Math.log(1000)) / (DAMPED_SEC * frequency * angle * angle);
  return (2 * k + 1 - Math.sqrt(4 * k + 1)) / (2 * k);
}

/**
 * One period of what the bridge feels when a string pulled aside at PLUCK_AT is let go: a push for
 * that part of the period and a weaker pull for the rest, its corners rounded, with a little noise
 * for the pick.
 */
function pluck(length: number) {
  const pushed = Math.max(1, Math.round(length * PLUCK_AT));
  const pick = noise(length);
  let smooth = 0;
  let burst = pick;
  // twice around, so that the end of the period meets its beginning
  for (let round = 0; round < 2; round += 1) {
    burst = pick.map((value, index) => {
      smooth += 0.5 * ((index < pushed ? 1 - PLUCK_AT : -PLUCK_AT) + PICK_NOISE * value - smooth);
      return smooth;
    });
  }
  const middle = burst.reduce((sum, value) => sum + value, 0) / length;
  return burst.map((value) => value - middle);
}

/** What the body adds: the part of the sound around one tone (the usual two-pole band-pass). */
function bandPass({ hz, q, level }: (typeof BODY)[number], sampleRate: number) {
  const angle = (2 * Math.PI * hz) / sampleRate;
  const alpha = Math.sin(angle) / (2 * q);
  const input = (level * alpha) / (1 + alpha);
  const last = (2 * Math.cos(angle)) / (1 + alpha);
  const older = (1 - alpha) / (1 + alpha);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x: number) => {
    const y = input * (x - x2) + last * y1 - older * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function pluckedString(frequency: number, sampleRate: number, seconds: number): Float32Array {
  const pole = dampingPole(frequency, sampleRate);
  // the filters hold the sound back a little too: the loop is that much shorter
  const loop = Math.max(2, sampleRate / frequency - pole / (1 - pole));
  const length = Math.max(1, Math.floor(loop - 0.3));
  const rest = loop - length;
  const allpass = (1 - rest) / (1 + rest);
  const keep = 10 ** (-3 / (ringSec(frequency) * frequency));

  const line = pluck(length);
  const sound = new Float32Array(Math.round(seconds * sampleRate));
  const [air, top] = BODY.map((tone) => bandPass(tone, sampleRate));
  let peak = 0;
  let at = 0;
  let damped = 0;
  let before = 0;
  let tuned = 0;
  for (let index = 0; index < sound.length; index += 1) {
    const value = line[at];
    damped = (1 - pole) * value + pole * damped;
    const turned = damped * keep;
    tuned = allpass * (turned - tuned) + before;
    before = turned;
    line[at] = tuned;
    at = at + 1 === length ? 0 : at + 1;

    const heard = value + air(value) + top(value);
    sound[index] = heard;
    peak = Math.max(peak, Math.abs(heard));
  }

  const fade = Math.max(1, Math.round(FADE_OUT_SEC * sampleRate));
  for (let index = 0; index < sound.length; index += 1) {
    sound[index] *= Math.min(1, (sound.length - 1 - index) / fade) / (peak || 1);
  }
  return sound;
}

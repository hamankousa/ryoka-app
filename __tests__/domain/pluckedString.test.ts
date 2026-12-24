import { pluckedString } from "../../src/domain/pluckedString";

const RATE = 44100;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const rms = (sound: Float32Array, from: number, to: number) => {
  let sum = 0;
  for (let index = Math.floor(from * RATE); index < Math.floor(to * RATE); index += 1) {
    sum += sound[index] ** 2;
  }
  return Math.sqrt(sum / ((to - from) * RATE));
};

/** The pitch, from how far the sound has to be shifted to lie on itself again. */
function pitchOf(sound: Float32Array, near: number) {
  const from = Math.floor(0.3 * RATE);
  const likeness = (lag: number) => {
    let sum = 0;
    for (let index = 0; index < 8192; index += 1) {
      sum += sound[from + index] * sound[from + index + lag];
    }
    return sum;
  };
  // over several periods, for a finer answer
  const periods = Math.max(1, Math.floor(near / 60));
  const middle = Math.round((periods * RATE) / near);
  let best = middle;
  for (let lag = middle - 12; lag <= middle + 12; lag += 1) {
    best = likeness(lag) > likeness(best) ? lag : best;
  }
  const [a, b, c] = [likeness(best - 1), likeness(best), likeness(best + 1)];
  return (periods * RATE) / (best + (a - c) / (2 * (a - 2 * b + c)));
}

describe("a plucked string", () => {
  it.each([40, 47, 52, 59, 64, 69, 76])("sounds note %i in tune", (note) => {
    const sound = pluckedString(hz(note), RATE, 1.5);
    expect(Math.abs(1200 * Math.log2(pitchOf(sound, hz(note)) / hz(note)))).toBeLessThan(6);
  });

  it("starts at once and dies away, as a string does", () => {
    const sound = pluckedString(hz(52), RATE, 3);
    expect(sound).toHaveLength(3 * RATE);
    expect(sound.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0)).toBeCloseTo(1, 5);
    expect(rms(sound, 0, 0.05)).toBeGreaterThan(rms(sound, 0.5, 0.7));
    expect(rms(sound, 0.5, 0.7)).toBeGreaterThan(rms(sound, 1.5, 1.7) * 1.3);
    expect(rms(sound, 1.5, 1.7)).toBeGreaterThan(0.005);
    expect(Math.abs(sound[sound.length - 1])).toBeLessThan(0.001);
  });

  it("is the same sound every time", () => {
    expect(pluckedString(220, 8000, 0.2)).toEqual(pluckedString(220, 8000, 0.2));
  });
});

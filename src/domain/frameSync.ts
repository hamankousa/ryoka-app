const DEFAULT_FPS = 60;
const MIN_FPS = 1;

export const MIDI_GUIDE_MAX_FPS = 100;
/**
 * How often the whole player hears the position of a MIDI song (time, scrubber). Only the
 * pitch guide follows every frame; redrawing the whole player that often wastes battery.
 */
export const PLAYER_POSITION_PUBLISH_FPS = 12;

function normalizeFps(fps: number) {
  if (!Number.isFinite(fps) || fps < MIN_FPS) {
    return DEFAULT_FPS;
  }
  return fps;
}

export function shouldAdvanceFrame(previousTimestampMs: number | null, nextTimestampMs: number, maxFps: number) {
  if (previousTimestampMs === null) {
    return true;
  }
  const next = Number.isFinite(nextTimestampMs) ? nextTimestampMs : previousTimestampMs;
  const elapsedMs = Math.max(0, next - previousTimestampMs);
  const minFrameIntervalMs = 1000 / normalizeFps(maxFps);
  return elapsedMs >= minFrameIntervalMs;
}

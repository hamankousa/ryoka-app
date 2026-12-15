/**
 * Motion helpers adapted from Apple's "Designing Fluid Interfaces" (WWDC 2018).
 * Pure functions so they can be unit tested and shared by every gesture.
 */

export type SpringConfig = {
  stiffness: number;
  damping: number;
  mass: number;
};

/**
 * Apple describes springs with two designer-friendly values:
 * - response: roughly how quickly the value gets to the target (seconds)
 * - dampingRatio: 1 = no overshoot, < 1 = bouncier
 * This converts them to the physics values React Native's Animated.spring takes.
 */
export function appleSpring(response: number, dampingRatio: number, mass = 1): SpringConfig {
  const safeResponse = Math.max(0.01, response);
  const stiffness = Math.pow((2 * Math.PI) / safeResponse, 2) * mass;
  const damping = (4 * Math.PI * dampingRatio * mass) / safeResponse;
  return { stiffness, damping, mass };
}

/** Default spring for UI that was not thrown by a gesture (no overshoot). */
export const SPRING_DEFAULT = appleSpring(0.35, 1);
/** Spring for sheets/drawers released with momentum (a little bounce). */
export const SPRING_SHEET = appleSpring(0.3, 0.86);

/**
 * Distance a flick would travel before stopping, given the release velocity in px/s.
 * Uses the exponential-decay form from Apple's sample code (same feel as scrolling).
 */
export function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.998) {
  if (!Number.isFinite(velocityPxPerSec) || velocityPxPerSec === 0) {
    return 0;
  }
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Soft boundary: the further past the edge, the less the content follows the finger. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  if (overshoot === 0 || dimension <= 0) {
    return 0;
  }
  const sign = overshoot < 0 ? -1 : 1;
  const distance = Math.abs(overshoot);
  return sign * ((distance * dimension * constant) / (dimension + constant * distance));
}

/**
 * Decide whether a sheet dragged by `translation` px (positive = toward dismiss) and
 * released at `velocity` px/s should close: project where it would come to rest
 * and close when that point is past half of the sheet's extent.
 */
export function shouldDismissByProjection({
  translation,
  velocity,
  extent,
}: {
  translation: number;
  velocity: number;
  extent: number;
}) {
  const safeExtent = extent > 0 ? extent : 600;
  const projected = translation + projectMomentum(velocity);
  return projected > safeExtent / 2;
}

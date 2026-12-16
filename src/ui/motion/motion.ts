import { cubicBezier } from "react-native-reanimated";

/**
 * Curves and durations shared by every animation in the app.
 *
 * What moves and what does not:
 * - Things touched all day (tabs, scrolling) do not animate.
 * - Press feedback is barely there: about 100ms in, a little longer out.
 * - Motion that answers an action (a switch sliding, play turning into pause) stays under 300ms.
 * - Only the Now Playing background moves by itself, slowly, and only while a song plays.
 */

/** Entering, leaving and press feedback: fast at first, then settling. */
export const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
/** Something moving from one place on the screen to another. */
export const EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);

export const PRESS_IN_MS = 100;
export const PRESS_OUT_MS = 220;
export const SWAP_MS = 160;
export const SLIDE_MS = 250;
export const APPEAR_MS = 280;

export const ms = (value: number) => `${value}ms` as const;

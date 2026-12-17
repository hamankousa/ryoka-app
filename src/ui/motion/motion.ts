import { useEffect, useRef } from "react";
import { Animated, Easing, EasingFunction, Platform } from "react-native";

/**
 * Curves and durations shared by every animation in the app.
 *
 * What moves and what does not:
 * - Things touched all day (tabs, scrolling) do not animate.
 * - Press feedback is barely there: about 100ms in, a little longer out.
 * - Motion that answers an action (a switch sliding, play turning into pause) stays under 300ms.
 * - Only the Now Playing background moves by itself, slowly, and only while a song plays.
 *
 * Everything runs on React Native's own Animated. (Reanimated was used here for a while, and on
 * Android it made the app crash now and then while switching tabs; see docs/decision-log.md.)
 */

/** Entering, leaving and press feedback: fast at first, then settling. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** Something moving from one place on the screen to another. */
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
/** A smooth back-and-forth, for things that keep moving. */
export const EASE_SWAY = Easing.inOut(Easing.ease);

export const PRESS_IN_MS = 100;
export const PRESS_OUT_MS = 220;
export const SWAP_MS = 160;
export const SLIDE_MS = 250;
export const APPEAR_MS = 280;

/**
 * Opacity and transform can be moved by the device itself, without waiting for JavaScript.
 * The web has no such driver.
 */
export const NATIVE_DRIVER = Platform.OS !== "web";

type EaseOptions = {
  durationMs: number;
  easing?: EasingFunction;
  /**
   * False for what the device cannot move on its own (colors, sizes). Such a value must not
   * drive opacity or transform of a view that is also moved by a native value.
   */
  native?: boolean;
  /** Jump straight to the target. */
  reduceMotion?: boolean;
};

/**
 * A number that starts at `target` and eases to every new `target` it is given:
 * the building block for "this changes smoothly when the state changes".
 */
export function useEasedValue(
  target: number,
  { durationMs, easing = EASE_OUT, native = true, reduceMotion = false }: EaseOptions,
) {
  const ref = useRef<Animated.Value | null>(null);
  if (ref.current === null) {
    ref.current = new Animated.Value(target);
  }
  const value = ref.current;
  useEffect(() => {
    if (reduceMotion) {
      value.stopAnimation();
      value.setValue(target);
      return;
    }
    const animation = Animated.timing(value, {
      toValue: target,
      duration: durationMs,
      easing,
      useNativeDriver: native && NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
  }, [durationMs, easing, native, reduceMotion, target, value]);
  return value;
}

/** A number that runs from 0 to 1 once, when the component appears. */
export function useEntrance(durationMs: number, easing: EasingFunction = EASE_OUT) {
  const ref = useRef<Animated.Value | null>(null);
  if (ref.current === null) {
    ref.current = new Animated.Value(0);
  }
  const value = ref.current;
  useEffect(() => {
    const animation = Animated.timing(value, {
      toValue: 1,
      duration: durationMs,
      easing,
      useNativeDriver: NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
    // plays once; to play again, mount a new component (give it a new key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

/** Maps 0..1 onto from..to (two numbers, or two colors). */
export function between(value: Animated.Value, from: number, to: number): Animated.AnimatedInterpolation<number>;
export function between(value: Animated.Value, from: string, to: string): Animated.AnimatedInterpolation<string>;
export function between(value: Animated.Value, from: number | string, to: number | string) {
  if (typeof from === "number" && typeof to === "number") {
    return value.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  }
  return value.interpolate({ inputRange: [0, 1], outputRange: [String(from), String(to)] });
}

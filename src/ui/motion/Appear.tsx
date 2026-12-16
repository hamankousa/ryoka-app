import { ReactNode } from "react";
import { StyleProp, ViewStyle } from "react-native";
import Animated, { CSSAnimationKeyframes, useReducedMotion } from "react-native-reanimated";

import { APPEAR_MS, EASE_OUT, ms } from "./motion";

type Props = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far below its place the content starts, in px. 0 = fade only. */
  rise?: number;
  durationMs?: number;
  testID?: string;
  pointerEvents?: "auto" | "none" | "box-none" | "box-only";
};

const FADE: CSSAnimationKeyframes = { from: { opacity: 0 }, to: { opacity: 1 } };
const riseCache = new Map<number, CSSAnimationKeyframes>();
function riseKeyframes(rise: number) {
  let keyframes = riseCache.get(rise);
  if (!keyframes) {
    keyframes = {
      from: { opacity: 0, transform: [{ translateY: rise }, { scale: 0.97 }] },
      to: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    };
    riseCache.set(rise, keyframes);
  }
  return keyframes;
}

/**
 * Plays once when it is mounted: the content fades in, optionally rising into place.
 * Give it a `key` to play again when what it shows is replaced.
 * With reduced motion it only fades.
 */
export function Appear({ children, style, rise = 0, durationMs = APPEAR_MS, testID, pointerEvents }: Props) {
  const reduceMotion = useReducedMotion();
  return (
    <Animated.View
      testID={testID}
      pointerEvents={pointerEvents}
      style={[
        style,
        {
          animationName: rise > 0 && !reduceMotion ? riseKeyframes(rise) : FADE,
          animationDuration: ms(durationMs),
          animationTimingFunction: EASE_OUT,
          animationFillMode: "backwards",
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

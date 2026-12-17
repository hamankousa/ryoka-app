import { ReactNode, useMemo } from "react";
import { Animated, StyleProp, ViewStyle } from "react-native";

import { useReduceMotion } from "../ios/useReduceMotion";
import { APPEAR_MS, between, useEntrance } from "./motion";

type Props = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far below its place the content starts, in px. 0 = fade only. */
  rise?: number;
  durationMs?: number;
  testID?: string;
  pointerEvents?: "auto" | "none" | "box-none" | "box-only";
};

/**
 * Plays once when it is mounted: the content fades in, optionally rising into place.
 * Give it a `key` to play again when what it shows is replaced.
 * With reduced motion it only fades.
 */
export function Appear({ children, style, rise = 0, durationMs = APPEAR_MS, testID, pointerEvents }: Props) {
  const reduceMotion = useReduceMotion();
  const progress = useEntrance(durationMs);
  const moves = rise > 0 && !reduceMotion;
  const motion = useMemo(
    () => ({
      opacity: progress,
      transform: moves ? [{ translateY: between(progress, rise, 0) }, { scale: between(progress, 0.97, 1) }] : [],
    }),
    [moves, progress, rise],
  );
  return (
    <Animated.View testID={testID} pointerEvents={pointerEvents} style={[style, motion]}>
      {children}
    </Animated.View>
  );
}

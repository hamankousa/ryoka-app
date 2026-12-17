import { ComponentRef, forwardRef, useMemo, useState } from "react";
import { Animated, Pressable, PressableProps, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { PRESS_IN_MS, PRESS_OUT_MS, between, useEasedValue } from "../motion/motion";
import { useReduceMotion } from "./useReduceMotion";

export type TapFeedback = "highlight" | "scale" | "opacity" | "none";

type Props = Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  /**
   * How the control answers the finger. Feedback appears on touch-down (not on release),
   * which is what makes a control feel direct.
   */
  feedback?: TapFeedback;
  /** Background shown while pressed when feedback = "highlight". */
  highlightColor?: string;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * The pressed look eases in quickly and eases back a little slower, so a control gives
 * under the finger instead of flipping between two states. A highlight (rows of a list)
 * shows at once, as list rows do on iOS.
 */
export const Tappable = forwardRef<ComponentRef<typeof View>, Props>(function Tappable(
  { style, feedback = "opacity", highlightColor, accessibilityRole = "button", onPressIn, onPressOut, ...rest },
  ref,
) {
  const [pressed, setPressed] = useState(false);
  const reduceMotion = useReduceMotion();
  const active = pressed && !rest.disabled;
  const press = useEasedValue(active ? 1 : 0, {
    durationMs: active ? PRESS_IN_MS : PRESS_OUT_MS,
    reduceMotion,
  });
  const restOpacity = StyleSheet.flatten(style)?.opacity;
  const pressMotion = useMemo(
    () => pressedMotion(feedback, press, typeof restOpacity === "number" ? restOpacity : 1),
    [feedback, press, restOpacity],
  );
  return (
    <AnimatedPressable
      ref={ref}
      accessibilityRole={accessibilityRole}
      style={[
        style,
        pressMotion,
        active && feedback === "highlight" ? { backgroundColor: highlightColor ?? "rgba(0,0,0,0.08)" } : null,
      ]}
      onPressIn={(event) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      {...rest}
    />
  );
});

function pressedMotion(feedback: TapFeedback, press: Animated.Value, restOpacity: number) {
  switch (feedback) {
    case "scale":
      return { opacity: between(press, restOpacity, 0.85), transform: [{ scale: between(press, 1, 0.96) }] };
    case "opacity":
      return { opacity: between(press, restOpacity, 0.45) };
    default:
      return null;
  }
}

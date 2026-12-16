import { ComponentRef, forwardRef, useState } from "react";
import { Pressable, PressableProps, StyleProp, View, ViewStyle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { EASE_OUT, PRESS_IN_MS, PRESS_OUT_MS, ms } from "../motion/motion";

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
 * under the finger instead of flipping between two states.
 */
export const Tappable = forwardRef<ComponentRef<typeof View>, Props>(function Tappable(
  { style, feedback = "opacity", highlightColor, accessibilityRole = "button", onPressIn, onPressOut, ...rest },
  ref,
) {
  const [pressed, setPressed] = useState(false);
  const reduceMotion = useReducedMotion();
  const active = pressed && !rest.disabled;
  return (
    <AnimatedPressable
      ref={ref}
      accessibilityRole={accessibilityRole}
      style={[
        restStyle(feedback),
        style,
        reduceMotion ? null : active ? transitionIn : transitionOut,
        active ? pressedStyle(feedback, highlightColor) : null,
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

const TRANSITION_PROPERTIES: Array<"opacity" | "transform" | "backgroundColor"> = [
  "opacity",
  "transform",
  "backgroundColor",
];
const transitionIn = {
  transitionProperty: TRANSITION_PROPERTIES,
  transitionDuration: ms(PRESS_IN_MS),
  transitionTimingFunction: EASE_OUT,
};
const transitionOut = { ...transitionIn, transitionDuration: ms(PRESS_OUT_MS) };

/** The resting value of whatever the pressed look changes, so there is something to ease from. */
function restStyle(feedback: TapFeedback): ViewStyle | null {
  switch (feedback) {
    case "scale":
      return { opacity: 1, transform: [{ scale: 1 }] };
    case "opacity":
      return { opacity: 1 };
    default:
      return null;
  }
}

function pressedStyle(feedback: TapFeedback, highlightColor?: string): ViewStyle | null {
  switch (feedback) {
    case "highlight":
      return { backgroundColor: highlightColor ?? "rgba(0,0,0,0.08)" };
    case "scale":
      return { opacity: 0.85, transform: [{ scale: 0.96 }] };
    case "opacity":
      return { opacity: 0.45 };
    default:
      return null;
  }
}

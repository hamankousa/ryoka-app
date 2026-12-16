import { ComponentRef, forwardRef } from "react";
import { Pressable, PressableProps, StyleProp, View, ViewStyle } from "react-native";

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

export const Tappable = forwardRef<ComponentRef<typeof View>, Props>(function Tappable(
  { style, feedback = "opacity", highlightColor, accessibilityRole = "button", ...rest },
  ref
) {
  return (
    <Pressable
      ref={ref}
      accessibilityRole={accessibilityRole}
      style={({ pressed }) => [style, pressed && !rest.disabled ? pressedStyle(feedback, highlightColor) : null]}
      {...rest}
    />
  );
});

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

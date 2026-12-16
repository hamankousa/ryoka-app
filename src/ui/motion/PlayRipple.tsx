import { useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { CSSAnimationKeyframes, useReducedMotion } from "react-native-reanimated";

import { EASE_OUT } from "./motion";

type Props = {
  isPlaying: boolean;
  color: string;
  /** Diameter of the button the ring starts from. */
  size: number;
};

const RING: CSSAnimationKeyframes = {
  from: { opacity: 0.4, transform: [{ scale: 1 }] },
  to: { opacity: 0, transform: [{ scale: 1.85 }] },
};

/**
 * One ring spreads out from the play button at the moment sound starts
 * (pressing play, or the next song beginning). Nothing shows with reduced motion.
 */
export function PlayRipple({ isPlaying, color, size }: Props) {
  const reduceMotion = useReducedMotion();
  const [starts, setStarts] = useState(0);
  const wasPlaying = useRef(isPlaying);

  useEffect(() => {
    if (isPlaying && !wasPlaying.current) {
      setStarts((count) => count + 1);
    }
    wasPlaying.current = isPlaying;
  }, [isPlaying]);

  if (starts === 0 || reduceMotion) {
    return null;
  }
  return (
    <Animated.View
      key={starts}
      pointerEvents="none"
      style={[
        styles.ring,
        { backgroundColor: color, borderRadius: size / 2, height: size, width: size },
        {
          animationName: RING,
          animationDuration: "520ms",
          animationTimingFunction: EASE_OUT,
          animationFillMode: "forwards",
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  ring: {
    position: "absolute",
  },
});

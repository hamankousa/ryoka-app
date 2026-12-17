import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, StyleSheet } from "react-native";

import { useReduceMotion } from "../ios/useReduceMotion";
import { between, useEntrance } from "./motion";

type Props = {
  isPlaying: boolean;
  color: string;
  /** Diameter of the button the ring starts from. */
  size: number;
};

const RING_MS = 520;

/**
 * One ring spreads out from the play button at the moment sound starts
 * (pressing play, or the next song beginning). Nothing shows with reduced motion.
 */
export function PlayRipple({ isPlaying, color, size }: Props) {
  const reduceMotion = useReduceMotion();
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
  return <Ring key={starts} color={color} size={size} />;
}

function Ring({ color, size }: { color: string; size: number }) {
  const progress = useEntrance(RING_MS);
  const motion = useMemo(
    () => ({ opacity: between(progress, 0.4, 0), transform: [{ scale: between(progress, 1, 1.85) }] }),
    [progress],
  );
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.ring, { backgroundColor: color, borderRadius: size / 2, height: size, width: size }, motion]}
    />
  );
}

const styles = StyleSheet.create({
  ring: {
    position: "absolute",
  },
});

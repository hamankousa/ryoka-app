import { useMemo } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { IconifyIcon } from "../icons/IconifyIcon";
import { useReduceMotion } from "../ios/useReduceMotion";
import { SWAP_MS, between, useEasedValue } from "./motion";

type Props = {
  isPlaying: boolean;
  size: number;
  color: string;
};

/** Play and pause sit on top of each other; one shrinks away while the other grows in. */
export function PlayPauseIcon({ isPlaying, size, color }: Props) {
  const reduceMotion = useReduceMotion();
  const pause = useEasedValue(isPlaying ? 1 : 0, { durationMs: SWAP_MS, reduceMotion });
  const layers = useMemo(
    () => ({
      play: { opacity: between(pause, 1, 0), transform: [{ scale: between(pause, 1, 0.6) }] },
      pause: { opacity: pause, transform: [{ scale: between(pause, 0.6, 1) }] },
    }),
    [pause],
  );
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[styles.layer, layers.play]}>
        <IconifyIcon name="play" size={size} color={color} />
      </Animated.View>
      <Animated.View style={[styles.layer, layers.pause]}>
        <IconifyIcon name="pause" size={size} color={color} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFill,
  },
});

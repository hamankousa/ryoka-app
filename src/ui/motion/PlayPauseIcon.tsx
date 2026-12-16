import { StyleSheet, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { IconifyIcon } from "../icons/IconifyIcon";
import { EASE_OUT, SWAP_MS, ms } from "./motion";

type Props = {
  isPlaying: boolean;
  size: number;
  color: string;
};

/** Play and pause sit on top of each other; one shrinks away while the other grows in. */
export function PlayPauseIcon({ isPlaying, size, color }: Props) {
  const reduceMotion = useReducedMotion();
  const transition = reduceMotion ? null : TRANSITION;
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[styles.layer, transition, isPlaying ? styles.hidden : styles.shown]}>
        <IconifyIcon name="play" size={size} color={color} />
      </Animated.View>
      <Animated.View style={[styles.layer, transition, isPlaying ? styles.shown : styles.hidden]}>
        <IconifyIcon name="pause" size={size} color={color} />
      </Animated.View>
    </View>
  );
}

const TRANSITION = {
  transitionDuration: ms(SWAP_MS),
  transitionProperty: ["opacity" as const, "transform" as const],
  transitionTimingFunction: EASE_OUT,
};

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFill,
  },
  shown: {
    opacity: 1,
    transform: [{ scale: 1 }],
  },
  hidden: {
    opacity: 0,
    transform: [{ scale: 0.6 }],
  },
});

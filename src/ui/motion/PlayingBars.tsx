import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { useReduceMotion } from "../ios/useReduceMotion";
import { EASE_SWAY, NATIVE_DRIVER } from "./motion";

type Props = {
  /** Bars dance while true; they shrink to a row of dots while the song is paused. */
  playing: boolean;
  color: string;
  /** Width and height of the mark. */
  size?: number;
  testID?: string;
};

/** Each bar follows its own sequence of heights and its own beat, so they never line up. */
const BARS = [
  { heights: [0.45, 1, 0.3, 0.75], durationMs: 1180 },
  { heights: [0.9, 0.35, 1, 0.5], durationMs: 940 },
  { heights: [0.3, 0.8, 0.55, 1], durationMs: 1320 },
  { heights: [0.7, 0.4, 0.9, 0.25], durationMs: 1060 },
];
const STILL_HEIGHTS = [0.55, 1, 0.7, 0.4];
export const PAUSED_HEIGHT = 0.22;

/**
 * The "this song is playing" mark: four bars that move like a level meter.
 * It replaces a still speaker icon, so a glance at a list shows which song is sounding.
 */
export function PlayingBars({ playing, color, size = 14, testID }: Props) {
  const reduceMotion = useReduceMotion();
  const gap = size * 0.1;
  const barWidth = (size - gap * (BARS.length - 1)) / BARS.length;
  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.root, { width: size, height: size, gap, opacity: playing ? 1 : 0.7 }]}
    >
      {BARS.map((bar, index) => (
        <Bar
          key={index}
          index={index}
          mode={!playing ? "paused" : reduceMotion ? "still" : "dancing"}
          color={color}
          width={barWidth}
        />
      ))}
    </View>
  );
}

type BarMode = "dancing" | "still" | "paused";

function Bar({ index, mode, color, width }: { index: number; mode: BarMode; color: string; width: number }) {
  const { heights, durationMs } = BARS[index];
  const restHeight = mode === "paused" ? PAUSED_HEIGHT : STILL_HEIGHTS[index];
  const height = useRef(new Animated.Value(mode === "dancing" ? heights[0] : restHeight)).current;

  useEffect(() => {
    if (mode !== "dancing") {
      height.stopAnimation();
      height.setValue(restHeight);
      return;
    }
    height.setValue(heights[0]);
    const step = durationMs / heights.length;
    const loop = Animated.loop(
      Animated.sequence(
        [...heights.slice(1), heights[0]].map((toValue) =>
          Animated.timing(height, { toValue, duration: step, easing: EASE_SWAY, useNativeDriver: NATIVE_DRIVER }),
        ),
      ),
    );
    loop.start();
    return () => loop.stop();
  }, [durationMs, height, heights, mode, restHeight]);

  return (
    <Animated.View
      testID={`playing-bar-${mode}`}
      style={[
        styles.bar,
        { backgroundColor: color, width, borderRadius: width / 2, transform: [{ scaleY: height }] },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: "flex-end",
    flexDirection: "row",
  },
  bar: {
    height: "100%",
    transformOrigin: "bottom",
  },
});

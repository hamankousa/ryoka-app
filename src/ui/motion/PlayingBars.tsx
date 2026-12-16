import { StyleSheet, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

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
const PAUSED_HEIGHT = 0.22;

const KEYFRAMES = BARS.map(({ heights }) => ({
  "0%": { transform: [{ scaleY: heights[0] }] },
  "25%": { transform: [{ scaleY: heights[1] }] },
  "50%": { transform: [{ scaleY: heights[2] }] },
  "75%": { transform: [{ scaleY: heights[3] }] },
  "100%": { transform: [{ scaleY: heights[0] }] },
}));

/**
 * The "this song is playing" mark: four bars that move like a level meter.
 * It replaces a still speaker icon, so a glance at a list shows which song is sounding.
 */
export function PlayingBars({ playing, color, size = 14, testID }: Props) {
  const reduceMotion = useReducedMotion();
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
        <Animated.View
          key={index}
          style={[
            styles.bar,
            { backgroundColor: color, width: barWidth, borderRadius: barWidth / 2 },
            !playing
              ? { transform: [{ scaleY: PAUSED_HEIGHT }] }
              : reduceMotion
                ? { transform: [{ scaleY: STILL_HEIGHTS[index] }] }
                : {
                    animationName: KEYFRAMES[index],
                    animationDuration: `${bar.durationMs}ms`,
                    animationIterationCount: "infinite",
                    animationTimingFunction: "ease-in-out",
                  },
          ]}
        />
      ))}
    </View>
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

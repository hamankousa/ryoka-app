import { useMemo } from "react";
import { StyleSheet, View, ViewStyle } from "react-native";
import Animated, { CSSAnimationKeyframes, useReducedMotion } from "react-native-reanimated";
import { SvgXml } from "react-native-svg";

type Props = {
  /** The lights drift while a song plays and hold still while it is paused. */
  playing: boolean;
  width: number;
  height: number;
  /** A light tone of the song's own color, for the second light. */
  tint: string;
};

/**
 * Each light is drawn small and stretched to its real size: a soft glow loses nothing when
 * enlarged, and the device only has to move a small picture around.
 */
const DRAWN_SIZE = 160;

type Light = {
  xml: string;
  /** Where the middle of the light rests, in px from the top left corner. */
  center: { x: number; y: number };
  duration: `${number}s`;
  path: CSSAnimationKeyframes;
};

function lightXml(id: string, color: string, opacity: number) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="0.6" stop-color="${color}" stop-opacity="${(opacity * 0.35).toFixed(3)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#${id})"/></svg>`;
}

/**
 * The one thing in the app that moves by itself: three soft lights wander slowly across the
 * Now Playing background, the same circles the song covers are drawn with.
 * They are faint enough to read lyrics over, and they stop when the music stops.
 */
export function DriftingLights({ playing, width, height, tint }: Props) {
  const reduceMotion = useReducedMotion();

  const lights = useMemo(() => {
    /** A stop on a light's way: how far it has moved (in screen widths/heights) and how wide it is. */
    const stop = (x: number, y: number, widths: number): ViewStyle => ({
      transform: [{ translateX: width * x }, { translateY: height * y }, { scale: (width * widths) / DRAWN_SIZE }],
    });
    const list: Light[] = [
      {
        xml: lightXml("np-light-a", "#FFFFFF", 0.26),
        center: { x: width * 0.05, y: width * 0.25 },
        duration: "19s",
        path: { "0%": stop(0, 0, 1.3), "50%": stop(0.46, 0.1, 1.55), "100%": stop(0.14, 0.28, 1.2) },
      },
      {
        xml: lightXml("np-light-b", tint, 0.5),
        center: { x: width * 0.9, y: height * 0.38 + width * 0.55 },
        duration: "27s",
        path: { "0%": stop(0, 0, 1.2), "50%": stop(-0.42, -0.14, 1), "100%": stop(-0.12, -0.32, 1.3) },
      },
      {
        xml: lightXml("np-light-c", tint, 0.36),
        center: { x: width * 0.15, y: height * 0.72 + width * 0.4 },
        duration: "33s",
        path: { "0%": stop(0, 0, 0.72), "50%": stop(0.5, -0.08, 0.92), "100%": stop(0.3, -0.26, 0.8) },
      },
    ];
    return list;
  }, [height, tint, width]);

  if (width <= 0 || height <= 0) {
    return null;
  }
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="now-playing-lights">
      {lights.map((light, index) => (
        <Animated.View
          key={index}
          renderToHardwareTextureAndroid
          shouldRasterizeIOS
          style={[
            styles.light,
            { left: light.center.x - DRAWN_SIZE / 2, top: light.center.y - DRAWN_SIZE / 2 },
            reduceMotion
              ? light.path["0%"]
              : {
                  animationName: light.path,
                  animationDuration: light.duration,
                  animationDirection: "alternate",
                  animationIterationCount: "infinite",
                  animationTimingFunction: "ease-in-out",
                  animationPlayState: playing ? "running" : "paused",
                },
          ]}
        >
          <SvgXml xml={light.xml} width={DRAWN_SIZE} height={DRAWN_SIZE} />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  light: {
    height: DRAWN_SIZE,
    position: "absolute",
    width: DRAWN_SIZE,
  },
});

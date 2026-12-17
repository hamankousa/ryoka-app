import { useEffect, useMemo, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { useReduceMotion } from "../ios/useReduceMotion";
import { EASE_SWAY, NATIVE_DRIVER } from "./motion";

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

/** A stop on a light's way: how far it has moved (in screen widths/heights) and how wide it is. */
type Stop = { x: number; y: number; widths: number };

type Light = {
  xml: string;
  /** Where the middle of the light rests, in px from the top left corner. */
  center: { x: number; y: number };
  /** One way along the path; the light then comes back the same way. */
  durationMs: number;
  /** Start, middle and end of the path. */
  path: [Stop, Stop, Stop];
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
  const reduceMotion = useReduceMotion();

  const lights = useMemo<Light[]>(
    () => [
      {
        xml: lightXml("np-light-a", "#FFFFFF", 0.26),
        center: { x: width * 0.05, y: width * 0.25 },
        durationMs: 19000,
        path: [
          { x: 0, y: 0, widths: 1.3 },
          { x: 0.46, y: 0.1, widths: 1.55 },
          { x: 0.14, y: 0.28, widths: 1.2 },
        ],
      },
      {
        xml: lightXml("np-light-b", tint, 0.5),
        center: { x: width * 0.9, y: height * 0.38 + width * 0.55 },
        durationMs: 27000,
        path: [
          { x: 0, y: 0, widths: 1.2 },
          { x: -0.42, y: -0.14, widths: 1 },
          { x: -0.12, y: -0.32, widths: 1.3 },
        ],
      },
      {
        xml: lightXml("np-light-c", tint, 0.36),
        center: { x: width * 0.15, y: height * 0.72 + width * 0.4 },
        durationMs: 33000,
        path: [
          { x: 0, y: 0, widths: 0.72 },
          { x: 0.5, y: -0.08, widths: 0.92 },
          { x: 0.3, y: -0.26, widths: 0.8 },
        ],
      },
    ],
    [height, tint, width],
  );

  if (width <= 0 || height <= 0) {
    return null;
  }
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="now-playing-lights">
      {lights.map((light, index) => (
        <DriftingLight key={index} light={light} moving={playing && !reduceMotion} width={width} height={height} />
      ))}
    </View>
  );
}

/** Where the light goes next: to the middle, the end, back to the middle, back to the start. */
const LEGS = [0.5, 1, 0.5, 0];

function DriftingLight({ light, moving, width, height }: { light: Light; moving: boolean; width: number; height: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  const leg = useRef(0);
  const at = useRef(0);

  useEffect(() => {
    if (!moving) {
      return;
    }
    let stopped = false;
    const legMs = light.durationMs / 2;
    const next = () => {
      if (stopped) {
        return;
      }
      const target = LEGS[leg.current];
      Animated.timing(progress, {
        toValue: target,
        // resuming halfway through a leg takes only the time that is left of it
        duration: Math.max(1, (Math.abs(target - at.current) / 0.5) * legMs),
        easing: EASE_SWAY,
        useNativeDriver: NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (!finished) {
          return;
        }
        at.current = target;
        leg.current = (leg.current + 1) % LEGS.length;
        next();
      });
    };
    next();
    return () => {
      stopped = true;
      progress.stopAnimation((value) => {
        at.current = value;
      });
    };
  }, [light.durationMs, moving, progress]);

  const motion = useMemo(() => {
    const along = (pick: (stop: Stop) => number) =>
      progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: light.path.map(pick) });
    return {
      transform: [
        { translateX: along((stop) => width * stop.x) },
        { translateY: along((stop) => height * stop.y) },
        { scale: along((stop) => (width * stop.widths) / DRAWN_SIZE) },
      ],
    };
  }, [height, light.path, progress, width]);

  return (
    <Animated.View
      renderToHardwareTextureAndroid
      shouldRasterizeIOS
      style={[
        styles.light,
        { left: light.center.x - DRAWN_SIZE / 2, top: light.center.y - DRAWN_SIZE / 2 },
        motion,
      ]}
    >
      <SvgXml xml={light.xml} width={DRAWN_SIZE} height={DRAWN_SIZE} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  light: {
    height: DRAWN_SIZE,
    position: "absolute",
    width: DRAWN_SIZE,
  },
});

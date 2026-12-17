import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Text } from "../fonts/Text";
import { NATIVE_DRIVER } from "../motion/motion";

import { SPRING_DEFAULT } from "../../domain/appleMotion";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, type } from "./typography";
import { useReduceMotion } from "./useReduceMotion";

type Option<T extends string | number> = {
  value: T;
  label: string;
  testID?: string;
};

type Props<T extends string | number> = {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
};

/**
 * iOS segmented control. The visible track is 36pt but every segment's touch
 * area is the full 44pt; the selected thumb slides with a critically damped spring.
 */
export function SegmentedControl<T extends string | number>({ options, value, onChange, accessibilityLabel }: Props<T>) {
  const { palette, resolvedTheme } = useAppSettings();
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );
  const position = useRef(new Animated.Value(index)).current;

  useEffect(() => {
    if (reduceMotion) {
      position.setValue(index);
      return;
    }
    Animated.spring(position, { toValue: index, ...SPRING_DEFAULT, useNativeDriver: NATIVE_DRIVER }).start();
  }, [index, position, reduceMotion]);

  const segmentWidth = width > 0 ? (width - 4) / options.length : 0;
  const thumbColor = resolvedTheme === "dark" ? "#636366" : "#FFFFFF";

  return (
    <View
      style={styles.root}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <View pointerEvents="none" style={[styles.track, { backgroundColor: palette.surfaceStrong }]} />
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              backgroundColor: thumbColor,
              width: segmentWidth,
              transform: [{ translateX: Animated.multiply(position, segmentWidth) }],
            },
          ]}
        />
      ) : null}
      <View style={styles.row}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Tappable
              key={String(option.value)}
              testID={option.testID}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              feedback="opacity"
              style={styles.segment}
              onPress={() => onChange(option.value)}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[styles.label, { color: palette.textPrimary }, selected && styles.labelSelected]}
              >
                {option.label}
              </Text>
            </Tappable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    height: MIN_TOUCH,
    justifyContent: "center",
  },
  track: {
    ...StyleSheet.absoluteFill,
    borderRadius: 10,
    bottom: 4,
    top: 4,
  },
  thumb: {
    borderRadius: 8,
    bottom: 6,
    elevation: 2,
    left: 2,
    position: "absolute",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    top: 6,
  },
  row: {
    flexDirection: "row",
    height: MIN_TOUCH,
    paddingHorizontal: 2,
  },
  segment: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  label: {
    ...type.subheadline,
    fontWeight: "500",
  },
  labelSelected: {
    fontWeight: "600",
  },
});

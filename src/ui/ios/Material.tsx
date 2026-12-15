import { BlurView } from "expo-blur";
import { ReactNode } from "react";
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { useAppSettings } from "../../features/settings/SettingsContext";

type Props = {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** Tint layer over the blur. Defaults to the bar material of the current theme. */
  tintColor?: string;
  testID?: string;
  pointerEvents?: "auto" | "none" | "box-none" | "box-only";
};

/**
 * Translucent "material": a blur of whatever scrolls underneath plus a thin tint,
 * used for floating chrome (tab bar, nav bar, mini player) so content stays visible.
 */
export function Material({ style, children, tintColor, testID, pointerEvents }: Props) {
  const { palette, resolvedTheme } = useAppSettings();
  const isDark = resolvedTheme === "dark";
  const tint =
    Platform.OS === "ios"
      ? isDark
        ? "systemChromeMaterialDark"
        : "systemChromeMaterialLight"
      : isDark
        ? "dark"
        : "light";
  return (
    <View style={[styles.root, style]} testID={testID} pointerEvents={pointerEvents}>
      <BlurView intensity={Platform.OS === "ios" ? 80 : 50} tint={tint} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tintColor ?? palette.tabBackground }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: "hidden",
  },
});

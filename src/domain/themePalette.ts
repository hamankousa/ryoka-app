import { ResolvedThemeMode } from "./appSettings";

/**
 * Colors follow Apple's iOS system colors (grouped background, label hierarchy,
 * separators, tint) so the app reads as a native iPhone app in light and dark.
 * Older keys are kept for compatibility with existing screens and tests.
 */
export type ThemePalette = {
  /** systemGroupedBackground: the page behind grouped cards */
  screenBackground: string;
  /** secondarySystemGroupedBackground: cards / cells */
  surfaceBackground: string;
  /** tertiary fill used behind chips, search fields and secondary buttons */
  surfaceStrong: string;
  /** opaque separator */
  border: string;
  /** label */
  textPrimary: string;
  /** secondaryLabel (kept at >=4.5:1 contrast on cells) */
  textSecondary: string;
  /** tertiaryLabel: placeholders, disabled */
  textTertiary: string;
  /** tint color */
  accent: string;
  /** text/icon color on top of accent fills */
  onAccent: string;
  /** translucent bar material (tab bar, nav bar, mini player) */
  tabBackground: string;
  tabBorder: string;
  tabActive: string;
  tabInactive: string;
  danger: string;
  success: string;
  warning: string;
  /** cell highlight while a finger is down */
  pressedBackground: string;
  /** dimming scrim behind modal sheets */
  scrim: string;
  /** hairline separator between cells (non-opaque) */
  separator: string;
};

const lightPalette: ThemePalette = {
  screenBackground: "#F2F2F7",
  surfaceBackground: "#FFFFFF",
  surfaceStrong: "rgba(118,118,128,0.12)",
  border: "#C6C6C8",
  textPrimary: "#000000",
  textSecondary: "#6E6E73",
  textTertiary: "#AEAEB2",
  accent: "#007AFF",
  onAccent: "#FFFFFF",
  tabBackground: "rgba(249,249,249,0.78)",
  tabBorder: "rgba(0,0,0,0.12)",
  tabActive: "#007AFF",
  tabInactive: "#8E8E93",
  danger: "#FF3B30",
  success: "#34C759",
  warning: "#FF9500",
  pressedBackground: "#D1D1D6",
  scrim: "rgba(0,0,0,0.32)",
  separator: "rgba(60,60,67,0.29)",
};

const darkPalette: ThemePalette = {
  screenBackground: "#000000",
  surfaceBackground: "#1C1C1E",
  surfaceStrong: "rgba(118,118,128,0.24)",
  border: "#38383A",
  textPrimary: "#FFFFFF",
  textSecondary: "#98989F",
  textTertiary: "#5A5A5F",
  accent: "#0A84FF",
  onAccent: "#FFFFFF",
  tabBackground: "rgba(30,30,32,0.78)",
  tabBorder: "rgba(255,255,255,0.10)",
  tabActive: "#0A84FF",
  tabInactive: "#8E8E93",
  danger: "#FF453A",
  success: "#30D158",
  warning: "#FF9F0A",
  pressedBackground: "#3A3A3C",
  scrim: "rgba(0,0,0,0.5)",
  separator: "rgba(84,84,88,0.6)",
};

export function getThemePalette(mode: ResolvedThemeMode): ThemePalette {
  return mode === "dark" ? darkPalette : lightPalette;
}

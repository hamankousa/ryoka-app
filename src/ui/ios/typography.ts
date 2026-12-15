import { TextStyle } from "react-native";

/**
 * iOS text styles (Dynamic Type "Large" sizes). Hierarchy comes from size + weight +
 * leading together. Large text gets slightly negative tracking, body stays at 0.
 * The font family itself comes from settings via src/ui/fonts/Text.tsx.
 */

export const type = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.4 },
  title1: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.3 },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.2 },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: "600", letterSpacing: -0.1 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  body: { fontSize: 17, lineHeight: 22, fontWeight: "400" },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: "400" },
  subheadline: { fontSize: 15, lineHeight: 20, fontWeight: "400" },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" },
  tabLabel: { fontSize: 10, lineHeight: 12, fontWeight: "600", letterSpacing: 0.1 },
} satisfies Record<string, TextStyle>;

/** Minimum touch target from Apple's HIG. */
export const MIN_TOUCH = 44;
/** Horizontal inset used by grouped lists and page content. */
export const PAGE_INSET = 16;

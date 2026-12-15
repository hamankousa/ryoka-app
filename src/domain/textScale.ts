/**
 * Text size. The type scale follows iOS (17pt body), which suits phones held close
 * but reads large in a desktop browser. "auto" shrinks text on the web, most on wide screens.
 */
export const TEXT_SIZES = ["auto", "small", "standard", "large"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const DEFAULT_TEXT_SIZE: TextSize = "auto";

export const TEXT_SIZE_LABELS: Record<TextSize, string> = {
  auto: "自動",
  small: "小",
  standard: "標準",
  large: "大",
};

const FIXED_SCALES: Record<Exclude<TextSize, "auto">, number> = {
  small: 0.88,
  standard: 1,
  large: 1.12,
};

/** Width from which a browser window is treated as a computer screen. */
export const DESKTOP_MIN_WIDTH = 700;
/** Never shrink text below this (px/pt). */
export const MIN_SCALED_FONT_SIZE = 10;

export function isTextSize(value: unknown): value is TextSize {
  return typeof value === "string" && (TEXT_SIZES as readonly string[]).includes(value);
}

export function resolveTextScale(size: TextSize, platformOs: string, windowWidth: number) {
  if (size !== "auto") {
    return FIXED_SCALES[size];
  }
  if (platformOs !== "web") {
    return 1;
  }
  return windowWidth >= DESKTOP_MIN_WIDTH ? 0.85 : 0.92;
}

/** Scale fontSize / lineHeight / letterSpacing of a flattened text style. */
export function scaleTextStyle<T extends { fontSize?: number; lineHeight?: number; letterSpacing?: number }>(
  style: T,
  scale: number,
): Partial<T> | null {
  if (scale === 1) {
    return null;
  }
  const scaled: Partial<T> = {};
  if (typeof style.fontSize === "number") {
    scaled.fontSize = Math.max(MIN_SCALED_FONT_SIZE, Math.round(style.fontSize * scale * 10) / 10) as T["fontSize"];
  }
  if (typeof style.lineHeight === "number") {
    scaled.lineHeight = (Math.round(style.lineHeight * scale * 10) / 10) as T["lineHeight"];
  }
  if (typeof style.letterSpacing === "number") {
    scaled.letterSpacing = (style.letterSpacing * scale) as T["letterSpacing"];
  }
  return Object.keys(scaled).length > 0 ? scaled : null;
}

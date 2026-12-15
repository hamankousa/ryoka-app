/**
 * Japanese fonts the app ships with (all SIL Open Font License, free to bundle),
 * plus "system" = the device's own font (Hiragino on iPhone, Noto on Android,
 * Meiryo UI on Windows — Meiryo UI itself may not be redistributed, so it is used
 * only where Windows already has it).
 */
export const APP_FONT_KEYS = ["biz-gothic", "biz-mincho", "zen-maru", "system"] as const;
export type AppFontKey = (typeof APP_FONT_KEYS)[number];

export const APP_FONT_LABELS: Record<AppFontKey, string> = {
  "biz-gothic": "BIZ UDPゴシック",
  "biz-mincho": "BIZ UDP明朝",
  "zen-maru": "Zen丸ゴシック",
  system: "端末の標準",
};

export const APP_FONT_DESCRIPTIONS: Record<AppFontKey, string> = {
  "biz-gothic": "読みやすさを重視したユニバーサルデザインのゴシック体",
  "biz-mincho": "長い文章や歌詞が読みやすい明朝体",
  "zen-maru": "やわらかい印象の丸ゴシック体",
  system: "iPhone はヒラギノ、Windows はメイリオ UI、Android は Noto",
};

/** Registered font family names (regular, bold). Must match the keys loaded by expo-font. */
export const APP_FONT_FAMILIES: Record<Exclude<AppFontKey, "system">, { regular: string; bold: string }> = {
  "biz-gothic": { regular: "BIZUDPGothic_400Regular", bold: "BIZUDPGothic_700Bold" },
  "biz-mincho": { regular: "BIZUDPMincho_400Regular", bold: "BIZUDPMincho_700Bold" },
  "zen-maru": { regular: "ZenMaruGothic_400Regular", bold: "ZenMaruGothic_700Bold" },
};

/** CSS fallback stacks used on the web (and for "system"). */
export const SYSTEM_SANS_STACK =
  '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Meiryo UI", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", system-ui, sans-serif';
export const SYSTEM_SERIF_STACK =
  '"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", serif';

export function isAppFontKey(value: unknown): value is AppFontKey {
  return typeof value === "string" && (APP_FONT_KEYS as readonly string[]).includes(value);
}

function isBoldWeight(weight: string | number | undefined) {
  if (weight === undefined || weight === null) {
    return false;
  }
  if (weight === "bold") {
    return true;
  }
  const numeric = Number(weight);
  return Number.isFinite(numeric) && numeric >= 600;
}

/** The font family to put on a piece of text, or undefined to use the device font. */
export function resolveFontFamily(font: AppFontKey, weight: string | number | undefined) {
  if (font === "system") {
    return undefined;
  }
  const families = APP_FONT_FAMILIES[font];
  return isBoldWeight(weight) ? families.bold : families.regular;
}

/** CSS font-family value for HTML content (lyrics) on the web. */
export function cssFontStack(font: AppFontKey, kind: "sans" | "serif") {
  const fallback = kind === "serif" || font === "biz-mincho" ? SYSTEM_SERIF_STACK : SYSTEM_SANS_STACK;
  if (font === "system") {
    return fallback;
  }
  return `"${APP_FONT_FAMILIES[font].regular}", ${fallback}`;
}

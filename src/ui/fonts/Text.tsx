import { ComponentRef, forwardRef } from "react";
import {
  Platform,
  Text as RNText,
  TextInput as RNTextInput,
  TextInputProps,
  TextProps,
  StyleSheet,
  TextStyle,
} from "react-native";

import { AppFontKey, SYSTEM_SANS_STACK, resolveFontFamily } from "../../domain/appFonts";
import { scaleTextStyle } from "../../domain/textScale";
import { useAppFonts } from "./FontProvider";

function fontStyle(font: AppFontKey, style: TextProps["style"], textScale: number): TextStyle | null {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  const scaled = scaleTextStyle(flat, textScale);
  const family = familyStyle(font, flat);
  if (!scaled) {
    return family;
  }
  return family ? { ...family, ...scaled } : scaled;
}

function familyStyle(font: AppFontKey, flat: TextStyle): TextStyle | null {
  if (flat.fontFamily) {
    // explicit choice (e.g. lyrics, monospace) wins
    return null;
  }
  const family = resolveFontFamily(font, flat.fontWeight);
  if (!family) {
    return Platform.OS === "web" ? { fontFamily: SYSTEM_SANS_STACK } : null;
  }
  // Bold comes from the bold file itself; asking for bold again would fake-embolden it.
  return {
    fontFamily: Platform.OS === "web" ? `"${family}", ${SYSTEM_SANS_STACK}` : family,
    fontWeight: "normal",
  };
}

/** Drop-in replacement for React Native's Text that applies the font chosen in settings. */
export const Text = forwardRef<ComponentRef<typeof RNText>, TextProps>(function AppText({ style, ...rest }, ref) {
  const { uiFont, textScale } = useAppFonts();
  const extra = fontStyle(uiFont, style, textScale);
  return <RNText ref={ref} style={extra ? [style, extra] : style} {...rest} />;
});

/** Phone browsers zoom into any input under 16px, so never shrink an input below that. */
function keepInputReadable(style: TextInputProps["style"], extra: TextStyle | null): TextStyle | null {
  if (Platform.OS !== "web" || typeof extra?.fontSize !== "number") {
    return extra;
  }
  const designed = (StyleSheet.flatten(style) as TextStyle | undefined)?.fontSize ?? 16;
  return { ...extra, fontSize: Math.max(extra.fontSize, Math.min(16, designed)) };
}

/** Drop-in replacement for React Native's TextInput with the chosen font. */
export const TextInput = forwardRef<ComponentRef<typeof RNTextInput>, TextInputProps>(function AppTextInput({ style, ...rest }, ref) {
  const { uiFont, textScale } = useAppFonts();
  const extra = keepInputReadable(style, fontStyle(uiFont, style, textScale));
  return <RNTextInput ref={ref} style={extra ? [style, extra] : style} {...rest} />;
});

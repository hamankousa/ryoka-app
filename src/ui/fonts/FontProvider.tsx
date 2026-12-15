import * as Font from "expo-font";
import { ReactNode, createContext, useContext, useEffect, useMemo, useState } from "react";
import { Platform, useWindowDimensions } from "react-native";

import { AppFontKey } from "../../domain/appFonts";
import { resolveTextScale } from "../../domain/textScale";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { getFontSources } from "./fontSources";

type FontState = {
  /** Font actually usable right now for app text ("system" until the chosen file has loaded). */
  uiFont: AppFontKey;
  /** Same for lyrics. */
  lyricsFont: AppFontKey;
  /** Multiplier for every font size (1 = as designed). */
  textScale: number;
};

const FontContext = createContext<FontState>({ uiFont: "system", lyricsFont: "system", textScale: 1 });

/**
 * Loads only the fonts chosen in settings. Text renders immediately with the device
 * font and switches once the file is ready, so a slow download never blocks the app.
 */
export function FontProvider({ children }: { children: ReactNode }) {
  const { settings } = useAppSettings();
  const [loaded, setLoaded] = useState<Partial<Record<AppFontKey, boolean>>>({ system: true });

  useEffect(() => {
    let active = true;
    for (const font of [settings.appFont, settings.lyricsFont]) {
      if (font === "system" || loaded[font]) {
        continue;
      }
      Font.loadAsync(getFontSources(font))
        .then(() => {
          if (active) {
            setLoaded((current) => ({ ...current, [font]: true }));
          }
        })
        .catch(() => {
          // keep the device font if a file cannot be loaded
        });
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.appFont, settings.lyricsFont]);

  const { width } = useWindowDimensions();
  const textScale = resolveTextScale(settings.textSize, Platform.OS, width);

  const value = useMemo<FontState>(
    () => ({
      uiFont: loaded[settings.appFont] ? settings.appFont : "system",
      lyricsFont: loaded[settings.lyricsFont] ? settings.lyricsFont : "system",
      textScale,
    }),
    [loaded, settings.appFont, settings.lyricsFont, textScale],
  );

  return <FontContext.Provider value={value}>{children}</FontContext.Provider>;
}

export function useAppFonts() {
  return useContext(FontContext);
}

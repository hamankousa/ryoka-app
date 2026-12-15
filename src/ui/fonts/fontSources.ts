import { AppFontKey } from "../../domain/appFonts";

/** Bundled font files. Required lazily per font so only the chosen ones are loaded. */
export function getFontSources(font: Exclude<AppFontKey, "system">): Record<string, number> {
  switch (font) {
    case "biz-gothic":
      return {
        BIZUDPGothic_400Regular: require("@expo-google-fonts/biz-udpgothic/400Regular/BIZUDPGothic_400Regular.ttf"),
        BIZUDPGothic_700Bold: require("@expo-google-fonts/biz-udpgothic/700Bold/BIZUDPGothic_700Bold.ttf"),
      };
    case "biz-mincho":
      return {
        BIZUDPMincho_400Regular: require("@expo-google-fonts/biz-udpmincho/400Regular/BIZUDPMincho_400Regular.ttf"),
        BIZUDPMincho_700Bold: require("@expo-google-fonts/biz-udpmincho/700Bold/BIZUDPMincho_700Bold.ttf"),
      };
    case "zen-maru":
      return {
        ZenMaruGothic_400Regular: require("@expo-google-fonts/zen-maru-gothic/400Regular/ZenMaruGothic_400Regular.ttf"),
        ZenMaruGothic_700Bold: require("@expo-google-fonts/zen-maru-gothic/700Bold/ZenMaruGothic_700Bold.ttf"),
      };
  }
}

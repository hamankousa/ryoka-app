import { useEffect } from "react";
import { Platform } from "react-native";

import RyokaSystemUi from "../../../modules/ryoka-system-ui";

/**
 * Android: the system buttons at the bottom (back, home, recent apps) follow the app's theme.
 * They stayed on a white strip in dark mode, because Android was told the theme only once,
 * at start-up, and never heard of the app's own light/dark setting.
 * Nothing to do on iOS, on the web or in Expo Go (no native part there).
 */
export function useSystemNavigationBar(dark: boolean) {
  useEffect(() => {
    if (Platform.OS !== "android" || !RyokaSystemUi) {
      return;
    }
    void RyokaSystemUi.setNavigationBarDark(dark).catch(() => undefined);
  }, [dark]);
}

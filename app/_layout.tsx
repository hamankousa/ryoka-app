import "../src/infra/zodConfig";
import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { BackHandler, Platform } from "react-native";

import { AppSettingsProvider, useAppSettings } from "../src/features/settings/SettingsContext";
import { FontProvider } from "../src/ui/fonts/FontProvider";
import { goBack } from "../src/ui/navigation/goBack";
import { AppErrorFallback } from "../src/ui/system/AppErrorFallback";
import { useSystemNavigationBar } from "../src/ui/system/useSystemNavigationBar";
import { applyPageChromeColor } from "../src/ui/web/pageChrome";
import {
  buildRoutePath,
  getCurrentRoutePath,
  isBackNavigationPending,
  parentRoutePath,
  recordBrowserHistoryMove,
  recordRoutePath,
  routePathFromLocation,
} from "../src/ui/navigation/routeHistory";

// A screen that throws while drawing shows "問題が起きました" (with a way to try again)
// instead of a blank page on the web or the app closing.
export const ErrorBoundary = AppErrorFallback;

/** The page the browser shows now, in the same form as the recorded paths. */
function currentBrowserPath() {
  const location = (globalThis as { location?: { pathname?: string; search?: string } }).location;
  return location?.pathname ? routePathFromLocation(location.pathname, location.search ?? "") : null;
}

function RootNavigator() {
  const { palette, resolvedTheme } = useAppSettings();
  const pathname = usePathname();
  const globalSearchParams = useGlobalSearchParams();

  useEffect(() => {
    recordRoutePath(
      buildRoutePath(
        pathname,
        globalSearchParams as Record<
          string,
          string | number | boolean | Array<string | number | boolean> | null | undefined
        >,
      ),
    );
  }, [globalSearchParams, pathname]);

  // Browser back / forward buttons: move our record of visited pages along with the browser,
  // so the app's own "戻る" afterwards still goes back (not forward to the page just left).
  useEffect(() => {
    if (Platform.OS !== "web") {
      return undefined;
    }
    const target = globalThis as {
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    };
    if (typeof target.addEventListener !== "function") {
      return undefined;
    }
    const onPopState = () => {
      const path = currentBrowserPath();
      if (path) {
        recordBrowserHistoryMove(path);
      }
    };
    target.addEventListener("popstate", onPopState);
    return () => target.removeEventListener?.("popstate", onPopState);
  }, []);

  // Android: the system buttons at the bottom follow the app's theme too.
  useSystemNavigationBar(resolvedTheme === "dark");

  // Browser: the page behind the app and the status bar follow the app's theme.
  useEffect(() => {
    if (Platform.OS === "web") {
      applyPageChromeColor(palette.screenBackground);
    }
  }, [palette.screenBackground]);

  // Android back button/gesture: on pages that show "戻る", do exactly what that button does
  // (the tab navigator alone would jump to the first tab). On the main tabs, let Android decide.
  useEffect(() => {
    if (Platform.OS !== "android") {
      return undefined;
    }
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // a second press before the first "戻る" has arrived: swallow it (it would skip a screen,
      // or close the app because the record already points at a main tab)
      if (isBackNavigationPending()) {
        return true;
      }
      const current = getCurrentRoutePath();
      if (current && parentRoutePath(current)) {
        goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, []);

  return (
    <>
      {/* expo-status-bar works in Expo Go; the per-screen statusBarStyle option
          needs UIViewControllerBasedStatusBarAppearance=YES and crashes there. */}
      <StatusBar style={resolvedTheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: palette.screenBackground },
          headerStyle: { backgroundColor: palette.surfaceBackground },
          headerTintColor: palette.textPrimary,
          headerTitleStyle: { fontWeight: "700" },
          animation: Platform.OS === "ios" ? "default" : "slide_from_right",
          animationDuration: 230,
          gestureEnabled: true,
          fullScreenGestureEnabled: Platform.OS === "ios",
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* Lyrics slides for a projector (web only): full screen, no tab bar. */}
        <Stack.Screen name="slides" options={{ headerShown: false, animation: "fade" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AppSettingsProvider>
      <FontProvider>
        <RootNavigator />
      </FontProvider>
    </AppSettingsProvider>
  );
}

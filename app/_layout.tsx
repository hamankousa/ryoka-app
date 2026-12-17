import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { BackHandler, Platform } from "react-native";

import { AppSettingsProvider, useAppSettings } from "../src/features/settings/SettingsContext";
import { FontProvider } from "../src/ui/fonts/FontProvider";
import { goBack } from "../src/ui/navigation/goBack";
import { useSystemNavigationBar } from "../src/ui/system/useSystemNavigationBar";
import { applyPageChromeColor } from "../src/ui/web/pageChrome";
import {
  buildRoutePath,
  getCurrentRoutePath,
  parentRoutePath,
  recordRoutePath,
} from "../src/ui/navigation/routeHistory";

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

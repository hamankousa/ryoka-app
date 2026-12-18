import type { BottomTabBarProps } from "expo-router/js-tabs";
import { Tabs } from "expo-router";
import { useLayoutEffect, useRef } from "react";
import { Animated, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "../../src/ui/fonts/Text";

import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { IconifyIcon } from "../../src/ui/icons/IconifyIcon";
import { IconifyIconName } from "../../src/ui/icons/iconifyXml";
import { BottomChromeProvider, useSetBottomChromeHeight } from "../../src/ui/ios/BottomChrome";
import { Material } from "../../src/ui/ios/Material";
import { Tappable } from "../../src/ui/ios/Tappable";
import { SWAP_MS, useEasedValue } from "../../src/ui/motion/motion";
import { useReduceMotion } from "../../src/ui/ios/useReduceMotion";
import { prepareSceneTransition, sceneTransitionOptions } from "../../src/ui/navigation/sceneTransition";
import { type } from "../../src/ui/ios/typography";
import { GlobalMiniPlayer } from "../../src/ui/player/GlobalMiniPlayer";
import { useSafeInsets } from "../../src/ui/ios/useSafeInsets";
import { InTabsContext } from "../../src/ui/navigation/useIsFocusedSafe";
import { AppErrorFallback } from "../../src/ui/system/AppErrorFallback";

// A tab screen that throws while drawing shows "問題が起きました" here, inside the app's
// settings and fonts, instead of a blank page (web) or the app closing.
export const ErrorBoundary = AppErrorFallback;

const PRIMARY_TABS: Array<{ name: string; title: string; icon: IconifyIconName }> = [
  { name: "home", title: "ホーム", icon: "tabHome" },
  { name: "search", title: "検索", icon: "tabSearch" },
  { name: "list", title: "一覧", icon: "tabList" },
  { name: "library", title: "ライブラリ", icon: "tabLibrary" },
];

/** The mark under the icon of the open tab; it fades over when another tab is chosen. */
function TabPill({ focused, color, reduceMotion }: { focused: boolean; color: string; reduceMotion: boolean }) {
  const opacity = useEasedValue(focused ? 1 : 0, { durationMs: SWAP_MS, reduceMotion });
  return <Animated.View style={[styles.iconPill, { backgroundColor: color, opacity }]} />;
}

/**
 * Floating chrome at the bottom: the mini player (only while something is loaded)
 * and the tab bar, both translucent so the page keeps scrolling underneath.
 */
function FloatingTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeInsets();
  const { palette, settings } = useAppSettings();
  const setChromeHeight = useSetBottomChromeHeight();
  const activeName = state.routes[state.index]?.name;
  const { width: windowWidth } = useWindowDimensions();
  const reduceMotion = useReduceMotion();

  // Decide how the page change looks (fade, slide in, slide back). A layout effect runs after
  // the navigator has rendered the new page but before it starts the animation.
  const shownName = useRef(activeName);
  useLayoutEffect(() => {
    const fromRoute = shownName.current;
    shownName.current = activeName;
    if (!fromRoute || !activeName || fromRoute === activeName) {
      return;
    }
    prepareSceneTransition({ fromRoute, toRoute: activeName, width: windowWidth, reduceMotion });
  }, [activeName, reduceMotion, windowWidth]);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.chrome, { paddingBottom: Math.max(insets.bottom - 6, 8) }]}
      onLayout={(event) => setChromeHeight(event.nativeEvent.layout.height)}
    >
      <GlobalMiniPlayer
        liquidGlassEnabled={settings.liquidGlassEnabled}
        midiGuideLookAheadSec={settings.midiGuideLookAheadSec}
      />
      <Material style={[styles.bar, { borderColor: palette.tabBorder }]}>
        <View style={styles.barRow} accessibilityRole="tablist">
          {PRIMARY_TABS.map((tab) => {
            const focused = activeName === tab.name;
            const route = state.routes.find((item) => item.name === tab.name);
            const color = focused ? palette.tabActive : palette.tabInactive;
            return (
              <Tappable
                key={tab.name}
                testID={`tab-${tab.name}`}
                accessibilityRole="tab"
                accessibilityLabel={tab.title}
                accessibilityState={{ selected: focused }}
                feedback="scale"
                style={styles.item}
                onPress={() => {
                  if (!route) {
                    return;
                  }
                  const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                  if (!focused && !event.defaultPrevented) {
                    navigateToTab(route.key);
                  }
                }}
              >
                {/* tabs switch at once (no sliding); only the mark under the icon fades over */}
                <View style={styles.iconSlot}>
                  <TabPill focused={focused} color={palette.surfaceStrong} reduceMotion={reduceMotion} />
                  <IconifyIcon name={tab.icon} size={22} color={color} />
                </View>
                <Text style={[styles.label, { color }]} numberOfLines={1}>
                  {tab.title}
                </Text>
              </Tappable>
            );
          })}
        </View>
      </Material>
    </View>
  );
}

export default function TabLayout() {
  return (
    <BottomChromeProvider>
      <InTabsContext.Provider value={true}>
      <Tabs
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarStyle: { position: "absolute" },
          // tabs cross-fade; deeper pages slide in and out (src/ui/navigation/sceneTransition.ts)
          ...sceneTransitionOptions(route.name),
        })}
      >
        <Tabs.Screen name="home" options={{ title: "ホーム" }} />
        <Tabs.Screen name="search" options={{ title: "検索" }} />
        <Tabs.Screen name="list" options={{ title: "一覧" }} />
        <Tabs.Screen name="library" options={{ title: "ライブラリ" }} />
        <Tabs.Screen name="settings" options={{ href: null, title: "設定" }} />
        <Tabs.Screen name="legal" options={{ href: null, title: "法務情報" }} />
        <Tabs.Screen name="playlists" options={{ href: null, title: "プレイリスト" }} />
        <Tabs.Screen name="playlist/[playlistId]" options={{ href: null, title: "プレイリスト" }} />
        <Tabs.Screen name="song/[songId]" options={{ href: null, title: "曲の詳細" }} />
        <Tabs.Screen name="lyrics/[songId]" options={{ href: null, title: "歌詞" }} />
        <Tabs.Screen name="score/[songId]" options={{ href: null, title: "楽譜" }} />
      </Tabs>
      </InTabsContext.Provider>
    </BottomChromeProvider>
  );
}

const styles = StyleSheet.create({
  chrome: {
    bottom: 0,
    gap: 8,
    left: 0,
    paddingHorizontal: 12,
    position: "absolute",
    right: 0,
  },
  bar: {
    alignSelf: "center",
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 10,
    maxWidth: 520,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    width: "100%",
  },
  barRow: {
    flexDirection: "row",
    height: 62,
    paddingHorizontal: 6,
  },
  item: {
    alignItems: "center",
    flex: 1,
    gap: 1,
    justifyContent: "center",
  },
  iconPill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 16,
  },
  iconSlot: {
    alignItems: "center",
    height: 32,
    justifyContent: "center",
    width: 56,
  },
  label: {
    ...type.tabLabel,
  },
});

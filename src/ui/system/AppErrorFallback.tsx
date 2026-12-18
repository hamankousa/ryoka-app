import * as ExpoRouter from "expo-router";
import type { ErrorBoundaryProps } from "expo-router";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { useAppSettings } from "../../features/settings/SettingsContext";

function reloadPage() {
  const location = (globalThis as { location?: { reload?: () => void } }).location;
  location?.reload?.();
}

function goHome() {
  try {
    (ExpoRouter as { router?: typeof ExpoRouter.router }).router?.replace("/home" as never);
  } catch {
    // the router itself may be what broke: "もう一度試す" below still redraws the screen
  }
}

/**
 * Shown instead of a screen that failed to draw, so the browser does not go blank and the
 * app does not close. Uses only plain React Native parts (not the app's fonts or chrome),
 * since those may be what failed.
 */
export function AppErrorFallback({ retry }: ErrorBoundaryProps) {
  const { palette } = useAppSettings();
  const isWeb = Platform.OS === "web";

  return (
    <View style={[styles.root, { backgroundColor: palette.screenBackground }]} testID="app-error-fallback">
      <View style={styles.card} accessibilityRole="alert">
        <Text style={[styles.title, { color: palette.textPrimary }]}>問題が起きました</Text>
        <Text style={[styles.body, { color: palette.textSecondary }]}>
          {isWeb
            ? "画面を表示できませんでした。「もう一度試す」を押してください。直らないときは「ページを再読み込み」を押してください。"
            : "画面を表示できませんでした。「もう一度試す」を押してください。直らないときは、アプリを一度終了してから開き直してください。"}
        </Text>
        <Pressable
          testID="app-error-retry"
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: palette.accent }]}
          onPress={() => void retry()}
        >
          <Text style={styles.primaryLabel}>もう一度試す</Text>
        </Pressable>
        <Pressable
          testID="app-error-home"
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: palette.surfaceBackground }]}
          onPress={() => {
            goHome();
            void retry();
          }}
        >
          <Text style={[styles.secondaryLabel, { color: palette.accent }]}>ホームへ戻る</Text>
        </Pressable>
        {isWeb ? (
          <Pressable
            testID="app-error-reload"
            accessibilityRole="button"
            style={[styles.button, { backgroundColor: palette.surfaceBackground }]}
            onPress={reloadPage}
          >
            <Text style={[styles.secondaryLabel, { color: palette.accent }]}>ページを再読み込み</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  card: {
    gap: 12,
    maxWidth: 420,
    width: "100%",
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    lineHeight: 28,
    textAlign: "center",
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 8,
    textAlign: "center",
  },
  button: {
    alignItems: "center",
    borderRadius: 12,
    justifyContent: "center",
    minHeight: 50,
    paddingHorizontal: 16,
  },
  primaryLabel: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "600",
  },
  secondaryLabel: {
    fontSize: 17,
    fontWeight: "600",
  },
});

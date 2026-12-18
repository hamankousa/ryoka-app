import * as ExpoRouter from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { useAppSettings } from "../src/features/settings/SettingsContext";
import { Text } from "../src/ui/fonts/Text";
import { MIN_TOUCH, type } from "../src/ui/ios/typography";

function goHome() {
  (ExpoRouter as { router?: typeof ExpoRouter.router }).router?.replace("/home" as never);
}

/**
 * An address the app does not have (a mistyped or old link). Only points the way home:
 * it does not list every page of the app the way the router's default page does.
 */
export default function NotFoundScreen() {
  const { palette } = useAppSettings();
  const StackScreen = (ExpoRouter as { Stack?: typeof ExpoRouter.Stack }).Stack?.Screen;

  return (
    <View style={[styles.root, { backgroundColor: palette.screenBackground }]} testID="not-found-screen">
      {StackScreen ? <StackScreen options={{ title: "ページが見つかりません", headerShown: false }} /> : null}
      <View style={styles.card}>
        <Text style={[styles.title, { color: palette.textPrimary }]} accessibilityRole="header">
          ページが見つかりません
        </Text>
        <Text style={[styles.body, { color: palette.textSecondary }]}>
          開こうとしたページはありません。リンクが古いか、アドレスが違っているのかもしれません。
        </Text>
        <Pressable
          testID="not-found-home"
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: palette.accent }]}
          onPress={goHome}
        >
          <Text style={styles.buttonLabel}>ホームへ</Text>
        </Pressable>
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
    ...type.title1,
    textAlign: "center",
  },
  body: {
    ...type.subheadline,
    marginBottom: 8,
    textAlign: "center",
  },
  button: {
    alignItems: "center",
    borderRadius: 12,
    justifyContent: "center",
    minHeight: MIN_TOUCH + 6,
  },
  buttonLabel: {
    ...type.headline,
    color: "#FFFFFF",
  },
});

import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { cssFontStack } from "../src/domain/appFonts";
import { useAppSettings } from "../src/features/settings/SettingsContext";
import { loadSlideSongs, parseSlideSongIds, SlideSong } from "../src/features/slides/loadSlideSongs";
import { createManifestRepository } from "../src/infra/manifestRepository";
import { useAppFonts } from "../src/ui/fonts/FontProvider";
import { Text } from "../src/ui/fonts/Text";
import { Screen } from "../src/ui/ios/Screen";
import { PAGE_INSET, type } from "../src/ui/ios/typography";
import { LoadingPulse } from "../src/ui/loading/LoadingPulse";
import { goBack } from "../src/ui/navigation/goBack";
import { LyricsSlideShow } from "../src/ui/slides/LyricsSlideShow";

const manifestRepository = createManifestRepository({});

/**
 * Lyrics slides for a projector or TV (browser only).
 * /slides?songs=m45,m40 — the songs in this order, one verse per slide.
 */
export default function SlidesScreen() {
  const { palette } = useAppSettings();
  const { lyricsFont } = useAppFonts();
  const params = useLocalSearchParams<{ songs?: string | string[] }>();
  const idsKey = parseSlideSongIds(params.songs).join(",");
  const [songs, setSongs] = useState<SlideSong[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web") {
      return undefined;
    }
    let mounted = true;
    setSongs(null);
    setErrorMessage(null);
    loadSlideSongs(manifestRepository, idsKey ? idsKey.split(",") : [])
      .then((loaded) => {
        if (mounted) {
          setSongs(loaded);
        }
      })
      .catch((error: unknown) => {
        if (mounted) {
          setErrorMessage(error instanceof Error ? error.message : "歌詞の読み込みに失敗しました。");
        }
      });
    return () => {
      mounted = false;
    };
  }, [idsKey]);

  if (Platform.OS !== "web") {
    return (
      <Screen title="スライド" showBack largeTitle={false}>
        <Text style={[styles.message, { color: palette.textSecondary }]}>
          スライドはブラウザ版（ryoka-app.pages.dev）だけで使えます。
        </Text>
      </Screen>
    );
  }

  if (errorMessage) {
    return (
      <Screen title="スライド" showBack largeTitle={false}>
        <Text style={[styles.message, { color: palette.danger }]}>{errorMessage}</Text>
      </Screen>
    );
  }

  if (!songs) {
    return (
      <View style={[styles.loading, { backgroundColor: "#050505" }]}>
        <LoadingPulse label="歌詞を読み込み中..." accentColor="#F4EFE4" textColor="#F4EFE4" hintColor="#A8A39A" />
      </View>
    );
  }

  return <LyricsSlideShow songs={songs} fontStack={cssFontStack(lyricsFont, "serif")} onExit={goBack} />;
}

const styles = StyleSheet.create({
  loading: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  message: {
    ...type.body,
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 24,
    textAlign: "center",
  },
});

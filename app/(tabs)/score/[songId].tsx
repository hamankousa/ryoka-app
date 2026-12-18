import { useLocalSearchParams } from "expo-router";
import { ReactNode, createElement, useEffect, useMemo, useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { Text } from "../../../src/ui/fonts/Text";
import { WebView } from "react-native-webview";

import { SongManifestItem } from "../../../src/domain/manifest";
import { downloadService } from "../../../src/features/download/downloadService";
import { loadSongs } from "../../../src/features/songs/loadSongs";
import {
  chooseScoreDisplay,
  resolveScorePages,
  resolveScoreSource,
} from "../../../src/features/score/resolveScoreSource";
import {
  buildScoreZoomUrl,
  clampScoreZoom,
  SCORE_ZOOM_DEFAULT,
  SCORE_ZOOM_MAX,
  SCORE_ZOOM_MIN,
  SCORE_ZOOM_STEP,
} from "../../../src/features/score/scoreZoom";
import { createManifestRepository } from "../../../src/infra/manifestRepository";
import { useAppSettings } from "../../../src/features/settings/SettingsContext";
import { IconifyIcon } from "../../../src/ui/icons/IconifyIcon";
import { useBottomChromeInset } from "../../../src/ui/ios/BottomChrome";
import { Material } from "../../../src/ui/ios/Material";
import { HeaderButton, Screen } from "../../../src/ui/ios/Screen";
import { Tappable } from "../../../src/ui/ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../../../src/ui/ios/typography";
import { LoadingPulse } from "../../../src/ui/loading/LoadingPulse";
import { ScoreView } from "../../../src/ui/score/ScoreView";

const manifestRepository = createManifestRepository({});

/** Web: let the browser's own PDF viewer show the score (the native WebView path is blank on web). */
function ScorePdfFrameOnWeb({ uri }: { uri: string }) {
  return createElement("iframe", {
    key: uri,
    src: uri,
    title: "楽譜",
    style: { border: 0, display: "block", flex: 1, height: "100%", width: "100%" },
  });
}

function openInBrowser(uri: string) {
  if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.open === "function") {
    window.open(uri, "_blank", "noopener");
    return;
  }
  void Linking.openURL(uri).catch(() => {});
}

type LoadedScore = {
  songId: string;
  song: SongManifestItem | null;
  offlineScorePath?: string;
  offlineScoreImages?: string[];
  errorMessage?: string;
};

export default function ScoreScreen() {
  const { palette } = useAppSettings();
  const bottomInset = useBottomChromeInset();
  const params = useLocalSearchParams<{ songId?: string }>();
  const songId = typeof params.songId === "string" ? params.songId : "";
  // Kept with the id it belongs to, and set in one go once the saved files are known: opening
  // another song never shows this one's score, nor the new song with the old song's saved files.
  const [loaded, setLoaded] = useState<LoadedScore | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(SCORE_ZOOM_DEFAULT);

  useEffect(() => {
    let mounted = true;
    async function run() {
      try {
        const result = await loadSongs(manifestRepository);
        if (!mounted) return;
        const found = result.songs.find((item) => item.id === songId) ?? null;
        if (!found) {
          setLoaded({ songId, song: null, errorMessage: "曲が見つかりません。" });
          return;
        }
        // only saved files that are really there; otherwise the online score is shown
        let offlineFiles: Awaited<ReturnType<typeof downloadService.getUsableOfflineFiles>> = null;
        try {
          offlineFiles = await downloadService.getUsableOfflineFiles(found.id);
        } catch {
          // an unreadable download record only means the score is shown from online
        }
        if (mounted) {
          setLoaded({
            songId,
            song: found,
            offlineScorePath: offlineFiles?.scorePath,
            offlineScoreImages: offlineFiles?.scoreImagePaths,
          });
        }
      } catch (error) {
        if (!mounted) return;
        setLoaded({
          songId,
          song: null,
          errorMessage: error instanceof Error ? error.message : "楽譜の読み込みに失敗しました。",
        });
      }
    }
    run();
    return () => {
      mounted = false;
    };
  }, [songId]);

  const current = loaded?.songId === songId ? loaded : null;
  const song = current?.song ?? null;
  const offlineScorePath = current?.offlineScorePath;
  const offlineScoreImages = current?.offlineScoreImages;
  const errorMessage = current?.errorMessage ?? null;

  const sourceUri = useMemo(() => {
    if (!song) return null;
    return resolveScoreSource(
      song,
      offlineScorePath ? { songId: song.id, scorePath: offlineScorePath } : undefined
    );
  }, [song, offlineScorePath]);

  const zoomedUri = useMemo(() => {
    if (!sourceUri) {
      return null;
    }
    return buildScoreZoomUrl(sourceUri, zoomPercent);
  }, [sourceUri, zoomPercent]);

  const isRemote = sourceUri ? /^https?:\/\//i.test(sourceUri) : false;

  // Phones draw the score from its page images (saved ones once downloaded), as the player does.
  const pages = useMemo(
    () => (song ? resolveScorePages(song, { songId: song.id, scoreImagePaths: offlineScoreImages }) : []),
    [offlineScoreImages, song]
  );

  const zoomOut = () => setZoomPercent((prev) => clampScoreZoom(prev - SCORE_ZOOM_STEP));
  const zoomIn = () => setZoomPercent((prev) => clampScoreZoom(prev + SCORE_ZOOM_STEP));
  const resetZoom = () => setZoomPercent(SCORE_ZOOM_DEFAULT);

  if (errorMessage) {
    return (
      <Screen title="楽譜" showBack largeTitle={false}>
        <View style={styles.centered}>
          <Text style={[styles.error, { color: palette.danger }]}>{errorMessage}</Text>
        </View>
      </Screen>
    );
  }

  const isWeb = Platform.OS === "web";
  const display = song ? chooseScoreDisplay(song, { platformOs: Platform.OS, pageCount: pages.length }) : null;
  const usePageImages = display === "pages";

  if (display === "none") {
    return (
      <Screen title="楽譜" showBack largeTitle={false}>
        <View style={styles.centered}>
          <Text style={[styles.message, { color: palette.textSecondary }]} testID="score-none">
            この曲の楽譜はありません。
          </Text>
        </View>
      </Screen>
    );
  }

  // Android's WebView cannot show a PDF. Without page images, offer the browser instead
  // (the score is not sent through any other viewer service).
  if (song && display === "browser" && song.score.pdfUrl) {
    const pdfUrl = song.score.pdfUrl;
    return (
      <Screen title="楽譜" showBack largeTitle={false}>
        <View style={styles.centered}>
          <Text style={[styles.message, { color: palette.textSecondary }]} testID="score-no-images">
            この楽譜は、アプリの中では表示できません。
          </Text>
          <Tappable
            testID="score-open-pdf"
            accessibilityLabel="楽譜をブラウザで開く"
            style={[styles.openButton, { backgroundColor: palette.accent }]}
            onPress={() => openInBrowser(pdfUrl)}
          >
            <Text style={[styles.openButtonLabel, { color: palette.onAccent ?? "#FFFFFF" }]}>ブラウザで開く</Text>
          </Tappable>
        </View>
      </Screen>
    );
  }

  if (!song || (!usePageImages && (!zoomedUri || !sourceUri))) {
    return (
      <Screen title="楽譜" showBack largeTitle={false}>
        <View style={styles.centered}>
          <LoadingPulse
            label="楽譜を読み込み中..."
            accentColor={palette.accent}
            textColor={palette.textPrimary}
            hintColor={palette.textSecondary}
          />
        </View>
      </Screen>
    );
  }

  // The zoom buttons only work where the viewer honors "#zoom=" (browser PDF viewer, local files).
  // A PDF loaded from the web in the iPhone's viewer ignores it: there the reader pinches instead.
  const showZoom = !usePageImages && (isWeb || !isRemote);

  const headerRight =
    isWeb && sourceUri ? (
      <HeaderButton
        icon="share"
        accessibilityLabel="楽譜を新しいタブで開く"
        testID="score-open-in-browser"
        onPress={() => openInBrowser(sourceUri)}
      />
    ) : undefined;

  const capsuleButton = (
    testID: string,
    accessibilityLabel: string,
    onPress: () => void,
    content: ReactNode,
    disabled = false,
    wide = false
  ) => (
    <Tappable
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      style={[styles.capsuleButton, wide && styles.capsuleButtonWide, disabled && styles.disabled]}
      onPress={onPress}
    >
      {content}
    </Tappable>
  );

  return (
    <Screen title="楽譜" showBack largeTitle={false} scroll={false} headerRight={headerRight}>
      <View
        style={[
          styles.viewer,
          // Keep the end of the score reachable above the floating tab bar (iOS uses contentInset instead).
          { backgroundColor: palette.screenBackground, paddingBottom: Platform.OS === "ios" && !usePageImages ? 0 : bottomInset },
        ]}
      >
        {usePageImages ? (
          <ScoreView pages={pages} testID="score-pages" />
        ) : !zoomedUri ? null : isWeb ? (
          <ScorePdfFrameOnWeb uri={zoomedUri} />
        ) : (
          <WebView
            source={{ uri: zoomedUri }}
            style={styles.webview}
            contentInset={{ bottom: bottomInset }}
            automaticallyAdjustContentInsets={false}
            scalesPageToFit
            setBuiltInZoomControls
            setDisplayZoomControls={false}
          />
        )}
      </View>

      {showZoom ? (
        <View pointerEvents="box-none" style={[styles.capsuleWrap, { bottom: bottomInset + 12 }]}>
          <View style={styles.capsuleShadow}>
          <Material style={[styles.capsule, { borderColor: palette.separator }]}>
            <View style={styles.capsuleRow}>
              {capsuleButton(
                "score-zoom-out",
                "縮小",
                zoomOut,
                <IconifyIcon name="zoomOut" size={22} color={palette.accent} />,
                zoomPercent <= SCORE_ZOOM_MIN
              )}
              {capsuleButton(
                "score-zoom-reset",
                `表示倍率 ${zoomPercent}%。押すと100%に戻します`,
                resetZoom,
                <Text style={[styles.zoomLabel, { color: palette.textPrimary }]}>{zoomPercent}%</Text>,
                false,
                true
              )}
              {capsuleButton(
                "score-zoom-in",
                "拡大",
                zoomIn,
                <IconifyIcon name="zoomIn" size={22} color={palette.accent} />,
                zoomPercent >= SCORE_ZOOM_MAX
              )}
            </View>
          </Material>
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  centered: {
    alignItems: "center",
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 48,
  },
  error: {
    ...type.body,
    textAlign: "center",
  },
  message: {
    ...type.body,
    textAlign: "center",
  },
  openButton: {
    alignItems: "center",
    borderRadius: 22,
    justifyContent: "center",
    marginTop: 20,
    minHeight: MIN_TOUCH,
    paddingHorizontal: 24,
  },
  openButtonLabel: {
    ...type.headline,
  },
  viewer: {
    flex: 1,
  },
  webview: {
    flex: 1,
  },
  capsuleWrap: {
    alignItems: "center",
    left: 0,
    position: "absolute",
    right: 0,
  },
  capsule: {
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
  },
  capsuleShadow: {
    borderRadius: 26,
    elevation: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
  },
  capsuleRow: {
    alignItems: "center",
    flexDirection: "row",
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  capsuleButton: {
    alignItems: "center",
    height: MIN_TOUCH,
    justifyContent: "center",
    minWidth: MIN_TOUCH,
  },
  capsuleButtonWide: {
    minWidth: 72,
  },
  disabled: {
    opacity: 0.35,
  },
  zoomLabel: {
    ...type.subheadline,
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
  },
});

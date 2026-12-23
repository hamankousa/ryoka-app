import { useLocalSearchParams } from "expo-router";
import { ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
import { Text } from "../../../src/ui/fonts/Text";
import { WebView } from "react-native-webview";

import { getAvailableAudioSources, SongManifestItem } from "../../../src/domain/manifest";
import { lyricsWebViewNavigationProps } from "../../../src/features/lyrics/lyricsWebView";
import {
  buildLyricsDocument,
  buildStyledLyricsHtml,
  LYRICS_READER_STYLE_ID,
} from "../../../src/features/lyrics/sanitizeLyricsInlineHtml";
import { useLyricsHtml } from "../../../src/features/lyrics/useLyricsHtml";
import { loadSongs } from "../../../src/features/songs/loadSongs";
import { createManifestRepository } from "../../../src/infra/manifestRepository";
import { cssFontStack } from "../../../src/domain/appFonts";
import { useAppSettings } from "../../../src/features/settings/SettingsContext";
import { useAppFonts } from "../../../src/ui/fonts/FontProvider";
import { useBottomChromeInset } from "../../../src/ui/ios/BottomChrome";
import { HeaderButton, Screen } from "../../../src/ui/ios/Screen";
import { PAGE_INSET, type } from "../../../src/ui/ios/typography";
import { LoadingPulse } from "../../../src/ui/loading/LoadingPulse";
import { openSlides } from "../../../src/ui/slides/openSlides";
import * as globalPlayer from "../../../src/features/player/globalPlayer";
import { IconifyIcon } from "../../../src/ui/icons/IconifyIcon";
import { Material } from "../../../src/ui/ios/Material";
import { Tappable } from "../../../src/ui/ios/Tappable";
import { MIN_TOUCH } from "../../../src/ui/ios/typography";

const manifestRepository = createManifestRepository({});

/** Reading sizes. The smallest keeps furigana (0.6em) at 10px or more. */
const LYRICS_FONT_SIZES = [17, 19, 21, 23, 26] as const;
const DEFAULT_FONT_INDEX = 1;
const LYRICS_LINE_HEIGHT = 1.8;
const LYRICS_MAX_WIDTH = 680;

// Remembered while the app is open, so every song opens at the size the reader chose.
let lastFontIndex = DEFAULT_FONT_INDEX;

type LoadedSong = {
  songId: string;
  song: SongManifestItem | null;
  allSongs: SongManifestItem[];
  errorMessage?: string;
};

const EMPTY_SONGS: SongManifestItem[] = [];

type ReaderColors = { text: string; subText: string; border: string; background: string; fontStack: string };

/**
 * Reader CSS shared by the web inline view and the native WebView.
 * `scope` is ".lyrics-root" for the inline HTML; on native the page's own CSS is overridden with !important.
 */
function buildReaderCss(scope: string, colors: ReaderColors, fontSizePx: number, important: boolean) {
  const imp = important ? " !important" : "";
  const root = scope || "body";
  const sel = (selector: string) => `${scope} ${selector}`.trim();
  return `
${root} { color: ${colors.text}${imp}; font-family: ${colors.fontStack}${imp}; font-size: ${fontSizePx}px${imp}; line-height: ${LYRICS_LINE_HEIGHT}${imp}; }
${sel("p")}, ${sel(".lyric-line")} { line-height: ${LYRICS_LINE_HEIGHT}${imp}; margin: 0 0 0.1em${imp}; }
${sel("rt")} { font-size: 0.6em${imp}; line-height: 1${imp}; }
${sel(".song-header")} { margin: 0 0 1.2em${imp}; }
${sel(".song-year")}, ${sel(".song-note")} { color: ${colors.subText}${imp}; font-size: 0.8em${imp}; }
${sel(".song-title")} { color: ${colors.text}${imp}; font-size: 1.4em${imp}; line-height: 1.35${imp}; margin: 0.1em 0 0.4em${imp}; }
${sel(".song-credits")} { display: grid; grid-template-columns: auto 1fr; gap: 0.1em 0.8em; font-size: 0.85em${imp}; line-height: 1.6${imp}; }
${sel(".song-credits dt")}, ${sel(".song-credits dd")} { color: ${colors.subText}${imp}; margin: 0${imp}; }
${sel(".verse")} { border-top: 1px solid ${colors.border}${imp}; margin-top: 1.1em${imp}; padding-top: 0.9em${imp}; }
${sel(".verse:first-child")} { border-top: none${imp}; margin-top: 0${imp}; padding-top: 0${imp}; }
${sel(".verse-label")} { color: ${colors.subText}${imp}; font-size: 0.8em${imp}; font-weight: 600${imp}; margin: 0 0 0.3em${imp}; }
`.trim();
}

/**
 * Native page CSS: full-page colors and a centered, width-limited column. The page holds only the
 * sanitized lyrics (not the content site's own <style>), so the few rules of that style the reader
 * CSS does not already set are repeated here, keeping the page looking as it did.
 */
function buildNativePageCss(colors: ReaderColors, fontSizePx: number, bottomPadding: number) {
  return `
html { -webkit-text-size-adjust: 100%; background-color: ${colors.background} !important; }
body { background-color: ${colors.background} !important; box-sizing: border-box; margin: 0 auto !important; max-width: ${LYRICS_MAX_WIDTH}px; padding: 20px ${PAGE_INSET + 4}px ${bottomPadding}px !important; }
.song-credits { align-items: start; }
.song-credits dt { font-weight: 700; }
.song-credits dd { overflow-wrap: anywhere; }
.verse-label { letter-spacing: 0.03em; }
${buildReaderCss("", colors, fontSizePx, true)}
`.trim();
}

/**
 * Sets the reader CSS on the page. Every style element with the reader id is updated: the page
 * carries one from the start, and the script run before the page loads may have added another.
 */
function buildStyleInjection(css: string) {
  return `(function(){var id="${LYRICS_READER_STYLE_ID}";var list=document.querySelectorAll('style[id="'+id+'"]');if(list.length===0){var s=document.createElement("style");s.id=id;(document.head||document.documentElement).appendChild(s);list=[s];}for(var i=0;i<list.length;i++){list[i].textContent=${JSON.stringify(
    css
  )};}})();true;`;
}

function LyricsHtmlOnWeb({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function LyricsScreen() {
  const { palette } = useAppSettings();
  const { lyricsFont, textScale } = useAppFonts();
  const bottomInset = useBottomChromeInset();
  const params = useLocalSearchParams<{ songId?: string }>();
  const songId = typeof params.songId === "string" ? params.songId : "";
  // Kept with the id they belong to, so opening another song never shows this one's title or
  // lyrics, not even for the first frame before the new song has loaded.
  const [loaded, setLoaded] = useState<LoadedSong | null>(null);
  const currentSongId = useCurrentSongId();
  const [reloadCount, setReloadCount] = useState(0);
  const [fontIndex, setFontIndex] = useState(lastFontIndex);
  const webViewRef = useRef<ComponentRef<typeof WebView>>(null);
  const fontSizePx = Math.round(LYRICS_FONT_SIZES[fontIndex] * textScale);

  useEffect(() => {
    let mounted = true;

    async function run() {
      try {
        const result = await loadSongs(manifestRepository);
        if (!mounted) return;
        const found = result.songs.find((item) => item.id === songId) ?? null;
        setLoaded(
          found
            ? { songId, song: found, allSongs: result.songs }
            : { songId, song: null, allSongs: [], errorMessage: "曲が見つかりません。" }
        );
      } catch (error) {
        if (!mounted) return;
        setLoaded({
          songId,
          song: null,
          allSongs: [],
          errorMessage: error instanceof Error ? error.message : "歌詞の読み込みに失敗しました。",
        });
      }
    }

    // a retry shows "loading" again rather than the old error
    setLoaded((previous) => (previous?.songId === songId && previous.song ? previous : null));
    run();
    return () => {
      mounted = false;
    };
  }, [songId, reloadCount]);

  const current = loaded?.songId === songId ? loaded : null;
  const song = current?.song ?? null;
  const allSongs = current?.allSongs ?? EMPTY_SONGS;
  // The saved copy of a downloaded song, else online. Native shows it as HTML text too:
  // Android's WebView refuses to open the saved file itself.
  const lyrics = useLyricsHtml(song, reloadCount);
  const lyricsHtml = lyrics.status === "ready" ? lyrics.html : null;
  const errorMessage = current?.errorMessage ?? (lyrics.status === "error" ? lyrics.message : null);

  const source = useMemo(() => (lyricsHtml === null ? null : { type: "html" as const, html: lyricsHtml }), [lyricsHtml]);

  const colors = useMemo<ReaderColors>(
    () => ({
      text: palette.textPrimary,
      subText: palette.textSecondary,
      border: palette.separator ?? palette.border,
      background: palette.screenBackground,
      // Bundled fonts exist on the web page; the native WebView falls back to the device's mincho.
      fontStack: cssFontStack(lyricsFont, "serif"),
    }),
    [lyricsFont, palette]
  );

  const styledInlineHtml = useMemo(() => {
    if (source?.type !== "html") {
      return "";
    }
    if (Platform.OS !== "web") {
      return "";
    }
    const base = buildStyledLyricsHtml(source.html, {
      textColor: colors.text,
      subTextColor: colors.subText,
      borderColor: colors.border,
      lineHeight: LYRICS_LINE_HEIGHT,
      fontSizePx,
    });
    return `${base}<style>${buildReaderCss(".lyrics-root", colors, fontSizePx, false)}</style>`;
  }, [colors, fontSizePx, source]);

  const nativePageCss = useMemo(
    () => buildNativePageCss(colors, fontSizePx, bottomInset + 32 + PLAY_BAR_SPACE),
    [bottomInset, colors, fontSizePx]
  );
  const nativeInjection = useMemo(() => buildStyleInjection(nativePageCss), [nativePageCss]);
  // The page starts with the CSS of the moment; later changes are injected, so changing the size
  // or theme does not reload the page (which would lose the reader's place).
  const nativePageCssRef = useRef(nativePageCss);
  nativePageCssRef.current = nativePageCss;
  const nativeSource = useMemo(
    () => (Platform.OS !== "web" && source ? { html: buildLyricsDocument(source.html, nativePageCssRef.current) } : null),
    [source]
  );

  // Re-apply the reader CSS when the size, theme or bottom bar changes (the page itself stays loaded).
  useEffect(() => {
    webViewRef.current?.injectJavaScript?.(nativeInjection);
  }, [nativeInjection]);

  const changeFontSize = (delta: number) => {
    setFontIndex((current) => {
      const next = Math.min(LYRICS_FONT_SIZES.length - 1, Math.max(0, current + delta));
      lastFontIndex = next;
      return next;
    });
  };

  const title = song?.title ?? "歌詞";

  // Start the song right from its lyrics (hidden once it is the song in the player).
  // Only the sources the song has; no bar for a song without any recording, nor for a piano-only
  // song where the piano does not play (iPhone, Expo Go).
  const canPlayHere = (globalPlayer as Partial<typeof globalPlayer>).canPlayOnThisDevice;
  // 歌 and ピアノ only: the transcribed melody (耳コピ) is chosen from the song's menu or the player.
  const playSources =
    song && (!canPlayHere || canPlayHere(song))
      ? getAvailableAudioSources(song).filter((source): source is "vocal" | "piano" => source !== "transcribed")
      : [];
  const playBar =
    song && currentSongId !== song.id && playSources.length > 0 ? (
      <View pointerEvents="box-none" style={[styles.playBarWrap, { bottom: bottomInset + 10 }]}>
        <View style={styles.playBarShadow}>
          <Material style={[styles.playBar, { borderColor: palette.separator }]} testID="lyrics-play-bar">
            {playSources.map((source) => (
              <Tappable
                key={source}
                testID={`lyrics-play-${source}`}
                accessibilityLabel={source === "vocal" ? "歌で再生" : "ピアノで再生"}
                feedback="scale"
                style={[styles.playButton, source === "vocal" && { backgroundColor: palette.accent }]}
                onPress={() => {
                  const queue = allSongs.length > 0 ? allSongs : [song];
                  globalPlayer.playSongWithQueue?.(queue, song, source, false)?.catch((error: unknown) => {
                    Alert.alert("再生できません", error instanceof Error ? error.message : "再生に失敗しました。");
                  });
                }}
              >
                <IconifyIcon
                  name={source === "vocal" ? "sourceVocal" : "sourcePiano"}
                  size={18}
                  color={source === "vocal" ? "#FFFFFF" : palette.accent}
                />
                <Text style={[styles.playLabel, { color: source === "vocal" ? "#FFFFFF" : palette.accent }]}>
                  {source === "vocal" ? "歌で再生" : "ピアノで再生"}
                </Text>
              </Tappable>
            ))}
          </Material>
        </View>
      </View>
    ) : null;
  const headerRight = source ? (
    <View style={styles.headerButtons}>
      {Platform.OS === "web" && song ? (
        <HeaderButton
          icon="slides"
          accessibilityLabel="スライドで映す（大きな画面用）"
          testID="lyrics-open-slides"
          onPress={() => openSlides([song.id])}
        />
      ) : null}
      <HeaderButton
        label="A−"
        accessibilityLabel="文字を小さくする"
        testID="lyrics-font-smaller"
        onPress={() => changeFontSize(-1)}
      />
      <HeaderButton
        label="A+"
        accessibilityLabel="文字を大きくする"
        testID="lyrics-font-larger"
        onPress={() => changeFontSize(1)}
      />
    </View>
  ) : undefined;

  if (errorMessage) {
    return (
      <Screen title={title} showBack largeTitle={false}>
        <View style={styles.centered}>
          <Text style={[styles.error, { color: palette.danger }]} testID="lyrics-error">
            {errorMessage}
          </Text>
          <Tappable
            testID="lyrics-retry"
            accessibilityLabel="歌詞をもう一度読み込む"
            feedback="scale"
            style={[styles.retryButton, { backgroundColor: palette.accent }]}
            onPress={() => setReloadCount((count) => count + 1)}
          >
            <Text style={styles.retryLabel}>もう一度読み込む</Text>
          </Tappable>
        </View>
      </Screen>
    );
  }

  if (!song || !source) {
    return (
      <Screen title={title} showBack largeTitle={false}>
        <View style={styles.centered}>
          <LoadingPulse
            label="歌詞を読み込み中..."
            accentColor={palette.accent}
            textColor={palette.textPrimary}
            hintColor={palette.textSecondary}
          />
        </View>
      </Screen>
    );
  }

  if (Platform.OS === "web") {
    return (
      <View style={styles.fill}>
        <Screen title={title} showBack largeTitle={false} headerRight={headerRight}>
          <View style={[styles.readingColumn, { paddingBottom: PLAY_BAR_SPACE }]} testID="lyrics-reader">
            <LyricsHtmlOnWeb html={styledInlineHtml} />
          </View>
        </Screen>
        {playBar}
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <Screen title={title} showBack largeTitle={false} headerRight={headerRight} scroll={false}>
        <WebView
          ref={webViewRef}
          // Only the sanitized lyrics, as a page of their own (about:blank): the reader CSS below
          // is the one script that runs in it, and it cannot open anything.
          source={nativeSource ?? { html: "" }}
          {...lyricsWebViewNavigationProps}
          style={[styles.webview, { backgroundColor: palette.screenBackground }]}
          injectedJavaScriptBeforeContentLoaded={nativeInjection}
          injectedJavaScript={nativeInjection}
          // The startup scripts alone did not apply on iOS (page stayed white, no room under
          // the bottom bars), so apply the reader CSS again once each page has loaded.
          onLoadEnd={() => webViewRef.current?.injectJavaScript?.(nativeInjection)}
          onMessage={() => undefined}
          testID="lyrics-reader"
        />
      </Screen>
      {playBar}
    </View>
  );
}

const PLAY_BAR_SPACE = 80;

/** Id of the song loaded in the player (null when none), kept up to date. */
function useCurrentSongId() {
  const read = () => {
    const getter = (globalPlayer as Partial<typeof globalPlayer>).getGlobalPlayerState;
    return typeof getter === "function" ? getter()?.currentSong?.id ?? null : null;
  };
  const [id, setId] = useState<string | null>(read);
  useEffect(() => {
    const subscribe = (globalPlayer as Partial<typeof globalPlayer>).subscribeGlobalPlayer;
    if (typeof subscribe !== "function") {
      return undefined;
    }
    return subscribe((state) => setId(state.currentSong?.id ?? null));
  }, []);
  return id;
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  playBarWrap: {
    alignItems: "center",
    left: 0,
    position: "absolute",
    right: 0,
  },
  playBarShadow: {
    borderRadius: 30,
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
  },
  playBar: {
    borderRadius: 30,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 6,
    padding: 6,
  },
  playButton: {
    alignItems: "center",
    borderRadius: 24,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: MIN_TOUCH + 4,
    paddingHorizontal: 18,
  },
  playLabel: {
    ...type.headline,
  },
  centered: {
    alignItems: "center",
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 48,
  },
  error: {
    ...type.body,
    textAlign: "center",
  },
  retryButton: {
    alignItems: "center",
    borderRadius: 22,
    justifyContent: "center",
    marginTop: 20,
    minHeight: MIN_TOUCH,
    paddingHorizontal: 22,
  },
  retryLabel: {
    ...type.body,
    color: "#FFFFFF",
    fontWeight: "600",
  },
  headerButtons: {
    flexDirection: "row",
  },
  readingColumn: {
    alignSelf: "center",
    maxWidth: LYRICS_MAX_WIDTH,
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 12,
    width: "100%",
  },
  webview: {
    flex: 1,
  },
});

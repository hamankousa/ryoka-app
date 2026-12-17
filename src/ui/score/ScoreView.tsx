import { ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { GestureResponderEvent, Image, Platform, ScrollView, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

import {
  clampZoom,
  offsetKeepingFocus,
  pinchZoom,
  stepZoom,
  touchDistance,
  ZOOM_MAX,
  ZOOM_MIN,
} from "../../domain/zoomView";
import { Text } from "../fonts/Text";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Tappable } from "../ios/Tappable";

export type ScoreViewProps = {
  /** The score as page images. */
  pages: string[];
  /**
   * A downloaded score PDF, for a song without page images. Only iOS can show it:
   * Android's WebView neither renders PDFs nor opens files on the phone.
   */
  offlinePdfUri?: string;
  testID?: string;
};

/** Height / width of an A4 page, used until the real image size is known. */
const A4_RATIO = 841.89 / 595.28;
/** On wide screens a page as wide as the window is too big to follow. */
const MAX_PAGE_WIDTH = 720;

export function ScoreView({ pages, offlinePdfUri, testID }: ScoreViewProps) {
  if (pages.length === 0 && offlinePdfUri && Platform.OS === "ios") {
    return (
      <View testID={testID} style={[styles.flex, styles.pdf]}>
        <WebView
          source={{ uri: offlinePdfUri }}
          style={styles.flex}
          scalesPageToFit
          setBuiltInZoomControls
          // Android: scroll here, not the now-playing sheet around it
          nestedScrollEnabled
        />
      </View>
    );
  }
  return <ZoomablePages pages={pages} testID={testID} />;
}

type Pinch = { startZoom: number; startDistance: number; focusX: number; focusY: number };

/** Score pages fitted to the width; zoom with two fingers or the − / ＋ buttons. */
function ZoomablePages({ pages, testID }: { pages: string[]; testID?: string }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [pinching, setPinching] = useState(false);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const zoomRef = useRef(1);
  const offset = useRef({ x: 0, y: 0 });
  const origin = useRef({ x: 0, y: 0 });
  const pinch = useRef<Pinch | null>(null);
  const wrapperRef = useRef<ComponentRef<typeof View>>(null);
  const verticalRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const horizontalRef = useRef<ComponentRef<typeof ScrollView>>(null);

  // Browser: let our pinch handle two fingers here instead of zooming the whole page.
  useEffect(() => {
    if (Platform.OS !== "web") {
      return;
    }
    const element = wrapperRef.current as unknown as HTMLElement | null;
    if (!element?.style) {
      return;
    }
    element.style.touchAction = "pan-x pan-y";
    const stop = (event: Event) => event.preventDefault();
    element.addEventListener("gesturestart", stop);
    return () => element.removeEventListener("gesturestart", stop);
  }, []);

  const fitWidth = Math.min(box.width, MAX_PAGE_WIDTH);
  const marginFor = useCallback((z: number) => Math.max(0, (box.width - fitWidth * z) / 2), [box.width, fitWidth]);

  const applyZoom = useCallback(
    (requested: number, focusX: number, focusY: number) => {
      const old = zoomRef.current;
      const next = clampZoom(requested);
      if (Math.abs(next - old) < 0.005) {
        return;
      }
      zoomRef.current = next;
      const x = offsetKeepingFocus(offset.current.x, focusX, old, next, marginFor(old), marginFor(next));
      const y = offsetKeepingFocus(offset.current.y, focusY, old, next);
      offset.current = { x, y };
      setZoom(next);
      requestAnimationFrame(() => {
        horizontalRef.current?.scrollTo({ x, y: 0, animated: false });
        verticalRef.current?.scrollTo({ x: 0, y, animated: false });
      });
    },
    [marginFor],
  );

  const onTouchStart = (event: GestureResponderEvent) => {
    const touches = event.nativeEvent.touches;
    if (touches.length === 2 && !pinch.current) {
      pinch.current = {
        startZoom: zoomRef.current,
        startDistance: touchDistance(touches[0], touches[1]),
        focusX: (touches[0].pageX + touches[1].pageX) / 2 - origin.current.x,
        focusY: (touches[0].pageY + touches[1].pageY) / 2 - origin.current.y,
      };
      setPinching(true);
    }
  };
  const onTouchMove = (event: GestureResponderEvent) => {
    const touches = event.nativeEvent.touches;
    const current = pinch.current;
    if (!current || touches.length < 2) {
      return;
    }
    const target = pinchZoom(current.startZoom, current.startDistance, touchDistance(touches[0], touches[1]));
    applyZoom(target, current.focusX, current.focusY);
  };
  const onTouchEnd = (event: GestureResponderEvent) => {
    if (pinch.current && event.nativeEvent.touches.length < 2) {
      pinch.current = null;
      setPinching(false);
    }
  };

  const pageWidth = fitWidth * zoom;
  const pageMargin = marginFor(zoom);

  return (
    <View
      ref={wrapperRef}
      testID={testID}
      style={styles.flex}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setBox({ width: Math.floor(width), height: Math.floor(height) });
        wrapperRef.current?.measureInWindow?.((x, y) => {
          origin.current = { x, y };
        });
      }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      {box.width > 0 ? (
        <ScrollView
          ref={verticalRef}
          style={styles.flex}
          scrollEnabled={!pinching}
          // Android: inside the now-playing sheet's ScrollView a plain one never gets the drag
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(event) => {
            offset.current.y = event.nativeEvent.contentOffset.y;
          }}
        >
          <ScrollView
            ref={horizontalRef}
            horizontal
            scrollEnabled={!pinching && zoom > ZOOM_MIN}
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={(event) => {
              offset.current.x = event.nativeEvent.contentOffset.x;
            }}
            contentContainerStyle={{ width: Math.max(box.width, pageWidth + pageMargin * 2) }}
          >
            <View style={{ marginLeft: pageMargin, width: pageWidth, paddingBottom: 56 }}>
              {pages.map((uri, index) => (
                <Image
                  key={uri}
                  testID={testID ? `${testID}-page-${index + 1}` : undefined}
                  accessibilityLabel={`楽譜 ${index + 1}ページ目`}
                  source={{ uri }}
                  resizeMode="contain"
                  onLoad={(event) => {
                    // the real page shape, once known (until then: A4)
                    const size = (event.nativeEvent as { source?: { width?: number; height?: number } } | undefined)
                      ?.source;
                    if (size?.width && size.height) {
                      const ratio = size.height / size.width;
                      setRatios((current) => (current[uri] === ratio ? current : { ...current, [uri]: ratio }));
                    }
                  }}
                  style={[styles.page, { width: pageWidth, height: pageWidth * (ratios[uri] ?? A4_RATIO) }]}
                />
              ))}
            </View>
          </ScrollView>
        </ScrollView>
      ) : null}

      <View style={styles.zoomBar}>
        <Tappable
          testID="score-zoom-out"
          accessibilityLabel="楽譜を小さく"
          disabled={zoom <= ZOOM_MIN}
          style={[styles.zoomButton, zoom <= ZOOM_MIN && styles.disabled]}
          onPress={() => applyZoom(stepZoom(zoomRef.current, -1), box.width / 2, box.height / 2)}
        >
          <IconifyIcon name="zoomOut" size={20} color="#FFFFFF" />
        </Tappable>
        <Tappable
          testID="score-zoom-reset"
          accessibilityLabel={`いまの大きさ ${Math.round(zoom * 100)}%。押すと幅に合わせる`}
          style={styles.zoomValue}
          onPress={() => applyZoom(ZOOM_MIN, 0, 0)}
        >
          <Text style={styles.zoomText}>{Math.round(zoom * 100)}%</Text>
        </Tappable>
        <Tappable
          testID="score-zoom-in"
          accessibilityLabel="楽譜を大きく"
          disabled={zoom >= ZOOM_MAX}
          style={[styles.zoomButton, zoom >= ZOOM_MAX && styles.disabled]}
          onPress={() => applyZoom(stepZoom(zoomRef.current, 1), box.width / 2, box.height / 2)}
        >
          <IconifyIcon name="zoomIn" size={20} color="#FFFFFF" />
        </Tappable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pdf: { borderRadius: 12, overflow: "hidden", backgroundColor: "#FFFFFF" },
  page: { backgroundColor: "#FFFFFF", borderRadius: 12, marginBottom: 12 },
  zoomBar: {
    position: "absolute",
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  zoomButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  zoomValue: { minWidth: 52, height: 44, alignItems: "center", justifyContent: "center" },
  zoomText: { color: "#FFFFFF", fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
  disabled: { opacity: 0.35 },
});

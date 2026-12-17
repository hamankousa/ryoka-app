import { ComponentRef, ReactNode, Ref, useCallback, useRef, useState } from "react";
import { Animated, NativeScrollEvent, NativeSyntheticEvent, Platform, ScrollView, StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { Text } from "../fonts/Text";

import { useAppSettings } from "../../features/settings/SettingsContext";
import { IconifyIcon } from "../icons/IconifyIcon";
import { IconifyIconName } from "../icons/iconifyXml";
import { goBack } from "../navigation/goBack";
import { SwipeBackContainer } from "../navigation/SwipeBackContainer";
import { useScrollToTopSafe } from "../navigation/useScrollToTopSafe";
import { useBottomChromeInset } from "./BottomChrome";
import { Material } from "./Material";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "./typography";
import { useSafeInsets } from "./useSafeInsets";

export const NAV_BAR_HEIGHT = 44;

const STICKY_ON_WEB = Platform.OS === "web" ? ({ position: "sticky", top: 0, zIndex: 5 } as unknown as ViewStyle) : null;

const AnimatedText = Animated.createAnimatedComponent(Text);

type Props = {
  /** Page title. Shown large at the top of the content, then small in the bar once scrolled. */
  title: string;
  /** Small line under the large title. */
  subtitle?: string;
  /** false: no large title, the bar always shows the small title (detail pages). */
  largeTitle?: boolean;
  showBack?: boolean;
  headerRight?: ReactNode;
  children: ReactNode;
  /** false: children fill the area under the bar and handle their own scrolling. */
  scroll?: boolean;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  /**
   * A row under the large title that stays in view, just below the bar, once the page has
   * scrolled up to it (the era buttons of the song list). Only with `scroll`.
   */
  stickyHeader?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
  keyboardShouldPersistTaps?: "always" | "handled" | "never";
};


/**
 * Page scaffold in the style of an iOS navigation stack: large title that collapses
 * into a translucent bar as the content scrolls underneath it.
 */
export function Screen({
  title,
  subtitle,
  largeTitle = true,
  showBack = false,
  headerRight,
  children,
  scroll = true,
  onScroll,
  scrollRef,
  stickyHeader,
  contentStyle,
  testID,
  keyboardShouldPersistTaps = "handled",
}: Props) {
  const { palette } = useAppSettings();
  const insets = useSafeInsets();
  const bottomInset = useBottomChromeInset();
  const scrollY = useRef(new Animated.Value(0)).current;
  // own handle on the scroll view (for "press the open tab again to go to the top"),
  // also handed to the page when it asked for one
  const ownScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const attachScrollRef = useCallback(
    (node: ComponentRef<typeof ScrollView> | null) => {
      ownScrollRef.current = node;
      if (typeof scrollRef === "function") {
        scrollRef(node);
      } else if (scrollRef) {
        (scrollRef as { current: ComponentRef<typeof ScrollView> | null }).current = node;
      }
    },
    [scrollRef]
  );
  useScrollToTopSafe(ownScrollRef);
  const barHeight = insets.top + NAV_BAR_HEIGHT;
  const collapsible = scroll && largeTitle;

  const barOpacity = collapsible
    ? scrollY.interpolate({ inputRange: [0, 12], outputRange: [0, 1], extrapolate: "clamp" })
    : 1;
  const smallTitleOpacity = collapsible
    ? scrollY.interpolate({ inputRange: [24, 44], outputRange: [0, 1], extrapolate: "clamp" })
    : 1;
  const largeTitleOpacity = collapsible
    ? scrollY.interpolate({ inputRange: [0, 30], outputRange: [1, 0], extrapolate: "clamp" })
    : 1;
  const largeTitleScale = collapsible
    ? scrollY.interpolate({ inputRange: [-120, 0], outputRange: [1.12, 1], extrapolate: "clamp" })
    : 1;

  const handleScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
    useNativeDriver: Platform.OS !== "web",
    listener: onScroll,
  });

  const bar = (
    <View style={[styles.bar, { height: barHeight }]} pointerEvents="box-none">
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barOpacity }]}>
        <Material style={StyleSheet.absoluteFill} />
        <View style={[styles.barHairline, { backgroundColor: palette.separator }]} />
      </Animated.View>
      <View style={[styles.barRow, { marginTop: insets.top }]} pointerEvents="box-none">
        <AnimatedText
          numberOfLines={1}
          accessibilityRole="header"
          style={[styles.barTitle, { color: palette.textPrimary, opacity: smallTitleOpacity }]}
        >
          {title}
        </AnimatedText>
        <View style={styles.barSide}>
          {showBack ? (
            <Tappable testID="nav-back" accessibilityLabel="戻る" style={styles.backButton} onPress={goBack}>
              <IconifyIcon name="navBack" size={22} color={palette.accent} />
              <Text style={[styles.backLabel, { color: palette.accent }]}>戻る</Text>
            </Tappable>
          ) : null}
        </View>
        <View style={[styles.barSide, styles.barRight]}>{headerRight}</View>
      </View>
    </View>
  );

  // The sticky row reaches the top of the scroll area when the page has scrolled by the
  // height of the large title; from there it is held just below the bar.
  const [largeTitleHeight, setLargeTitleHeight] = useState(0);
  const stickyBackdropOpacity = scrollY.interpolate({
    inputRange: [Math.max(0, largeTitleHeight - 8), Math.max(1, largeTitleHeight)],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const hasSticky = scroll && stickyHeader != null;
  const stickyBlock = hasSticky ? (
    // Pulled up by the bar's height and padded by the same amount: the row itself stays where
    // it was, but when held at the top of the scroll area it sits below the bar, not under it.
    <View
      pointerEvents="box-none"
      style={[{ marginTop: -barHeight, paddingTop: barHeight }, STICKY_ON_WEB]}
      testID="screen-sticky-header"
    >
      <View>
        {/* solid (not see-through like the bar): the buttons must stay readable over the list */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.screenBackground, opacity: stickyBackdropOpacity }]}
        >
          <View style={[styles.barHairline, { backgroundColor: palette.separator }]} />
        </Animated.View>
        {stickyHeader}
      </View>
    </View>
  ) : null;

  const largeTitleBlock = largeTitle ? (
    <Animated.View
      onLayout={hasSticky ? (event) => setLargeTitleHeight(event.nativeEvent.layout.height) : undefined}
      style={[
        styles.largeTitleBlock,
        { opacity: largeTitleOpacity, transform: [{ scale: largeTitleScale }] },
        Platform.OS === "web" ? ({ transformOrigin: "left center" } as object) : null,
      ]}
    >
      <Text accessibilityRole="header" style={[styles.largeTitle, { color: palette.textPrimary }]} numberOfLines={2}>
        {title}
      </Text>
      {subtitle ? <Text style={[styles.subtitle, { color: palette.textSecondary }]}>{subtitle}</Text> : null}
    </Animated.View>
  ) : null;

  const page = (
    <View style={[styles.root, { backgroundColor: palette.screenBackground }]} testID={testID}>
      {scroll ? (
        <Animated.ScrollView
          ref={attachScrollRef as never}
          style={styles.flex}
          contentContainerStyle={[
            { paddingTop: barHeight + (largeTitle ? 0 : 8), paddingBottom: bottomInset + 32 },
            contentStyle,
          ]}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps={keyboardShouldPersistTaps}
          keyboardDismissMode="on-drag"
          scrollIndicatorInsets={{ top: barHeight, bottom: bottomInset }}
          // Native scroll views hold the row themselves; in the browser the row is CSS sticky
          // (STICKY_ON_WEB): the browser's own wrapper would cut off the room kept for the bar.
          stickyHeaderIndices={hasSticky && Platform.OS !== "web" ? [largeTitleBlock ? 1 : 0] : undefined}
        >
          {largeTitleBlock}
          {stickyBlock}
          {children}
        </Animated.ScrollView>
      ) : (
        <View style={[styles.flex, { paddingTop: barHeight }, contentStyle]}>{children}</View>
      )}
      {bar}
    </View>
  );
  // Detail pages: swipe from the left edge to go back (iOS).
  return showBack ? <SwipeBackContainer>{page}</SwipeBackContainer> : page;
}

export { goBack };

type HeaderButtonProps = {
  icon?: IconifyIconName;
  label?: string;
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string;
};

/** Plain tinted button for the right side of the bar (icon or short text, 44×44 touch). */
export function HeaderButton({ icon, label, onPress, accessibilityLabel, testID }: HeaderButtonProps) {
  const { palette } = useAppSettings();
  return (
    <Tappable testID={testID} accessibilityLabel={accessibilityLabel} style={styles.headerButton} onPress={onPress}>
      {icon ? <IconifyIcon name={icon} size={24} color={palette.accent} /> : null}
      {label ? <Text style={[styles.headerButtonLabel, { color: palette.accent }]}>{label}</Text> : null}
    </Tappable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  bar: {
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 10,
  },
  barHairline: {
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    left: 0,
    position: "absolute",
    right: 0,
  },
  barRow: {
    alignItems: "center",
    flexDirection: "row",
    height: NAV_BAR_HEIGHT,
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  barSide: {
    alignItems: "center",
    flexDirection: "row",
    minWidth: 88,
  },
  barRight: {
    justifyContent: "flex-end",
  },
  barTitle: {
    ...type.headline,
    left: 96,
    position: "absolute",
    right: 96,
    textAlign: "center",
  },
  backButton: {
    alignItems: "center",
    flexDirection: "row",
    height: MIN_TOUCH,
    paddingLeft: 4,
    paddingRight: 10,
  },
  backLabel: {
    ...type.body,
  },
  largeTitleBlock: {
    paddingBottom: 4,
    paddingHorizontal: PAGE_INSET + 4,
    paddingTop: 4,
  },
  largeTitle: {
    ...type.largeTitle,
  },
  subtitle: {
    ...type.subheadline,
    marginTop: 2,
  },
  headerButton: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
    height: MIN_TOUCH,
    justifyContent: "center",
    minWidth: MIN_TOUCH,
    paddingHorizontal: 8,
  },
  headerButtonLabel: {
    ...type.body,
    fontWeight: "600",
  },
});

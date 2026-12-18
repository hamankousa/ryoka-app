import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "../fonts/Text";

import { SPRING_DEFAULT, SPRING_SHEET, rubberband, shouldDismissByProjection } from "../../domain/appleMotion";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { IconifyIcon } from "../icons/IconifyIcon";
import { IconifyIconName } from "../icons/iconifyXml";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "./typography";
import { useReduceMotion } from "./useReduceMotion";
import { useSafeInsets } from "./useSafeInsets";

export type SheetAction = {
  key: string;
  label: string;
  icon?: IconifyIconName;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  testID?: string;
  /** Keep the sheet open after the action (e.g. switching to a sub view). */
  keepOpen?: boolean;
  /** Small trailing text, e.g. a status. */
  detail?: string;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  /** Leading visual in the header (e.g. song artwork). */
  headerAccessory?: ReactNode;
  groups?: SheetAction[][];
  /** Custom content shown instead of / after the action groups. */
  children?: ReactNode;
  testID?: string;
  cancelLabel?: string;
};

/**
 * Bottom sheet for contextual actions. It rises from the bottom edge and leaves the
 * same way; it can be dragged and flicked away, and the decision to close is made
 * from where the flick would land, not where the finger let go.
 */
export function ActionSheet({
  visible,
  onClose,
  title,
  subtitle,
  headerAccessory,
  groups = [],
  children,
  testID,
  cancelLabel = "キャンセル",
}: Props) {
  const { palette } = useAppSettings();
  const insets = useSafeInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [mounted, setMounted] = useState(visible);
  // While the sheet slides away, nothing in it can be pressed or grabbed: a second tap on
  // "外す" would otherwise act on whatever the sheet shows next.
  const [closing, setClosing] = useState(false);
  const sheetHeightRef = useRef(windowHeight * 0.6);
  const translateY = useRef(new Animated.Value(windowHeight)).current;
  const closingRef = useRef(false);
  const mountedRef = useRef(visible);
  const unmountedRef = useRef(false);
  // Each animation gets a number; the end of an older one (stopped by a newer one) is ignored.
  const animationIdRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const scrimOpacity = translateY.interpolate({
    inputRange: [0, Math.max(1, sheetHeightRef.current)],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  const setClosingState = useCallback((value: boolean) => {
    closingRef.current = value;
    setClosing(value);
  }, []);

  const unmountSheet = useCallback(() => {
    mountedRef.current = false;
    setMounted(false);
  }, []);

  /**
   * Moves the sheet. `done` runs when the move ends, and with `evenIfStopped` also when it is
   * cut short (e.g. the sheet was grabbed while leaving), but never for a move replaced by a newer one.
   */
  const animateTo = useCallback(
    (toValue: number, velocity = 0, done?: () => void, evenIfStopped = false) => {
      const animationId = ++animationIdRef.current;
      if (reduceMotion) {
        translateY.setValue(toValue);
        done?.();
        return;
      }
      Animated.spring(translateY, {
        toValue,
        velocity,
        ...(velocity !== 0 ? SPRING_SHEET : SPRING_DEFAULT),
        useNativeDriver: Platform.OS !== "web",
        restDisplacementThreshold: 0.5,
        restSpeedThreshold: 0.5,
      }).start(({ finished }) => {
        if (animationId !== animationIdRef.current) {
          return;
        }
        if (finished || evenIfStopped) {
          done?.();
        }
      });
    },
    [reduceMotion, translateY]
  );

  const finishClose = useCallback(() => {
    if (unmountedRef.current || !closingRef.current) {
      return;
    }
    setClosingState(false);
    unmountSheet();
    onCloseRef.current();
  }, [setClosingState, unmountSheet]);

  const dismiss = useCallback(
    (velocity = 0) => {
      if (closingRef.current) {
        return;
      }
      setClosingState(true);
      // even when the slide is stopped halfway the sheet still closes, so it can never be left
      // half open with every button (and the back gesture) ignored
      animateTo(sheetHeightRef.current + 40, velocity, finishClose, true);
    },
    [animateTo, finishClose, setClosingState]
  );

  useEffect(() => {
    if (visible) {
      setClosingState(false);
      mountedRef.current = true;
      setMounted(true);
      translateY.setValue(sheetHeightRef.current + 40);
      animateTo(0);
    } else if (mountedRef.current) {
      // the parent closed it: take it away now, whatever it was doing
      const wasClosing = closingRef.current;
      animationIdRef.current += 1;
      translateY.stopAnimation();
      setClosingState(false);
      unmountSheet();
      if (wasClosing) {
        // the sheet had started closing itself and its onClose never ran
        onCloseRef.current();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      animationIdRef.current += 1;
      translateY.stopAnimation();
    };
  }, [translateY]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          !closingRef.current && Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          translateY.stopAnimation();
        },
        onPanResponderMove: (_e, g) => {
          translateY.setValue(g.dy >= 0 ? g.dy : rubberband(g.dy, sheetHeightRef.current));
        },
        onPanResponderRelease: (_e, g) => {
          const velocity = g.vy * 1000;
          if (shouldDismissByProjection({ translation: g.dy, velocity, extent: sheetHeightRef.current })) {
            dismiss(g.vy);
          } else {
            animateTo(0, g.vy);
          }
        },
        onPanResponderTerminate: () => animateTo(0),
      }),
    [animateTo, dismiss, translateY]
  );

  if (!mounted) {
    return null;
  }

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => dismiss()}>
      <View style={styles.root} testID={testID} pointerEvents={closing ? "none" : "auto"}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim, opacity: scrimOpacity }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="閉じる"
            onPress={() => dismiss()}
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: palette.screenBackground,
              marginBottom: Math.max(insets.bottom, 8),
              maxHeight: windowHeight * 0.88 - insets.top,
              transform: [{ translateY }],
            },
          ]}
          onLayout={(event) => {
            sheetHeightRef.current = event.nativeEvent.layout.height;
          }}
        >
          <View {...pan.panHandlers}>
            <View style={styles.grabberZone}>
              <View style={[styles.grabber, { backgroundColor: palette.textTertiary }]} />
            </View>
            {title ? (
              <View style={styles.header}>
                {headerAccessory}
                <View style={styles.headerTexts}>
                  <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={2}>
                    {title}
                  </Text>
                  {subtitle ? (
                    <Text style={[styles.subtitle, { color: palette.textSecondary }]} numberOfLines={2}>
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
          <ScrollView bounces={false} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {groups.map((group, groupIndex) => (
              <View key={groupIndex} style={[styles.group, { backgroundColor: palette.surfaceBackground }]}>
                {group.map((action, index) => (
                  <View key={action.key}>
                    {index > 0 ? (
                      <View style={[styles.separator, { backgroundColor: palette.separator }]} />
                    ) : null}
                    <Tappable
                      testID={action.testID}
                      accessibilityLabel={action.label}
                      feedback="highlight"
                      highlightColor={palette.pressedBackground}
                      disabled={action.disabled}
                      style={[styles.action, action.disabled && styles.disabled]}
                      onPress={() => {
                        if (closingRef.current) {
                          return;
                        }
                        action.onPress();
                        if (!action.keepOpen) {
                          dismiss();
                        }
                      }}
                    >
                      <Text
                        style={[
                          styles.actionLabel,
                          { color: action.destructive ? palette.danger : palette.textPrimary },
                        ]}
                        numberOfLines={1}
                      >
                        {action.label}
                      </Text>
                      {action.detail ? (
                        <Text style={[styles.actionDetail, { color: palette.textSecondary }]} numberOfLines={1}>
                          {action.detail}
                        </Text>
                      ) : null}
                      {action.icon ? (
                        <IconifyIcon
                          name={action.icon}
                          size={22}
                          color={action.destructive ? palette.danger : palette.textPrimary}
                        />
                      ) : null}
                    </Tappable>
                  </View>
                ))}
              </View>
            ))}
            {children}
          </ScrollView>
          <Tappable
            testID={testID ? `${testID}-cancel` : undefined}
            feedback="highlight"
            highlightColor={palette.pressedBackground}
            style={[styles.cancel, { backgroundColor: palette.surfaceBackground }]}
            onPress={() => dismiss()}
          >
            <Text style={[styles.cancelLabel, { color: palette.accent }]}>{cancelLabel}</Text>
          </Tappable>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    alignSelf: "center",
    borderRadius: 30,
    marginHorizontal: 8,
    maxWidth: 560,
    overflow: "hidden",
    paddingBottom: 8,
    width: "96%",
  },
  grabberZone: {
    alignItems: "center",
    height: 20,
    justifyContent: "center",
  },
  grabber: {
    borderRadius: 3,
    height: 5,
    width: 36,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    paddingBottom: 12,
    paddingHorizontal: PAGE_INSET + 4,
  },
  headerTexts: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    ...type.headline,
  },
  subtitle: {
    ...type.footnote,
    marginTop: 2,
  },
  body: {
    gap: 10,
    paddingBottom: 10,
    paddingHorizontal: 10,
  },
  group: {
    borderRadius: 16,
    overflow: "hidden",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: PAGE_INSET,
  },
  action: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    minHeight: MIN_TOUCH + 8,
    paddingHorizontal: PAGE_INSET,
  },
  actionLabel: {
    ...type.body,
    flex: 1,
  },
  actionDetail: {
    ...type.subheadline,
  },
  disabled: {
    opacity: 0.4,
  },
  cancel: {
    alignItems: "center",
    borderRadius: 16,
    justifyContent: "center",
    marginHorizontal: 10,
    minHeight: MIN_TOUCH + 8,
  },
  cancelLabel: {
    ...type.headline,
  },
});

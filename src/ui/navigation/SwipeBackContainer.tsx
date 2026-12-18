import { PropsWithChildren, useMemo } from "react";
import { PanResponder, PanResponderGestureState, Platform, StyleSheet, View } from "react-native";
import { goBack } from "./goBack";

type Props = PropsWithChildren<{
  enabled?: boolean;
  edgeWidth?: number;
  backgroundColor?: string;
}>;

const SWIPE_BACK_DISTANCE = 72;
const SWIPE_BACK_VELOCITY = 0.55;

type SwipeStart = Pick<PanResponderGestureState, "x0" | "dx" | "dy">;

/**
 * Whether a moving finger is the swipe back: it started at the left edge of the window (detail
 * pages fill the window, so that is where the page begins) and goes right more than up or down.
 */
export function isEdgeSwipeStart(gesture: SwipeStart, edgeWidth: number) {
  return gesture.x0 <= edgeWidth && gesture.dx > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy);
}

/** Whether a finished swipe went far (or fast) enough to go back. */
export function shouldCompleteSwipeBack(gesture: Pick<PanResponderGestureState, "dx" | "vx">) {
  return gesture.dx >= SWIPE_BACK_DISTANCE || gesture.vx >= SWIPE_BACK_VELOCITY;
}

/**
 * Detail pages: swipe from the left edge to go back (iOS).
 *
 * The page itself watches for the swipe (in the capture phase, only for a sideways move that
 * started at the edge). There is no see-through strip laid over the edge any more: such a strip
 * sat on top of the "戻る" arrow in the corner and took its taps.
 */
export function SwipeBackContainer({
  children,
  enabled = Platform.OS === "ios",
  edgeWidth = 28,
  backgroundColor,
}: Props) {
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          enabled && isEdgeSwipeStart(gestureState, edgeWidth),
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_event, gestureState) => {
          if (enabled && shouldCompleteSwipeBack(gestureState)) {
            goBack();
          }
        },
      }),
    [edgeWidth, enabled]
  );

  return (
    <View
      testID="swipe-back-container"
      style={[styles.container, backgroundColor ? { backgroundColor } : null]}
      {...(enabled ? responder.panHandlers : null)}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

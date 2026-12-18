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

type SwipeStart = Pick<PanResponderGestureState, "dx" | "dy"> & {
  /** Where the finger first touched, from the left edge of the window. */
  startX: number;
};

/**
 * Whether a moving finger is the swipe back: it started at the left edge of the window (detail
 * pages fill the window, so that is where the page begins) and goes right more than up or down.
 */
export function isEdgeSwipeStart(gesture: SwipeStart, edgeWidth: number) {
  return gesture.startX <= edgeWidth && gesture.dx > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy);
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
  const responder = useMemo(() => {
    // Where the current touch began. The gesture's own x0 cannot be used here: PanResponder
    // sets it only once this view has taken the touch, and it is 0 until then, which made
    // every sideways drag anywhere on the page (a slider, a sideways list) count as the swipe.
    let startX = Number.POSITIVE_INFINITY;
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (event) => {
        if (event.nativeEvent.touches.length <= 1) {
          startX = event.nativeEvent.pageX;
        }
        // only watching: the touch goes on to the page (the 戻る arrow can be tapped)
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
        enabled && isEdgeSwipeStart({ startX, dx: gestureState.dx, dy: gestureState.dy }, edgeWidth),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_event, gestureState) => {
        if (enabled && shouldCompleteSwipeBack(gestureState)) {
          goBack();
        }
      },
    });
  }, [edgeWidth, enabled]);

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

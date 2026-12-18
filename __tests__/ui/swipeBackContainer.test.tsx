import { render, screen } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";

jest.mock("../../src/ui/navigation/goBack", () => ({ goBack: jest.fn() }));

import { goBack } from "../../src/ui/navigation/goBack";
import { isEdgeSwipeStart, shouldCompleteSwipeBack, SwipeBackContainer } from "../../src/ui/navigation/SwipeBackContainer";

/** A one-finger touch event as the responder system hands it over (started at startX, now at x). */
function touchEvent(startX: number, x: number, timestamp: number, y = 300) {
  return {
    nativeEvent: { touches: [{}], pageX: x, pageY: y },
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: timestamp,
      touchBank: [
        {
          touchActive: true,
          startPageX: startX,
          startPageY: 300,
          startTimeStamp: 1,
          currentPageX: x,
          currentPageY: y,
          currentTimeStamp: timestamp,
          previousPageX: startX,
          previousPageY: 300,
          previousTimeStamp: 1,
        },
      ],
    },
  } as never;
}

describe("SwipeBackContainer", () => {
  it("lays nothing over the page, so the 戻る arrow at the left edge can be tapped", async () => {
    await render(
      <SwipeBackContainer enabled>
        <Pressable testID="nav-back" onPress={() => {}}>
          <Text>戻る</Text>
        </Pressable>
      </SwipeBackContainer>
    );

    const container = screen.getByTestId("swipe-back-container");
    // the only thing inside is the page itself (no see-through strip on top of it)
    expect(container.children).toHaveLength(1);
    expect(screen.getByTestId("nav-back")).toBeTruthy();
    // the swipe is watched by the page, in the capture phase, only once a finger moves
    expect(typeof container.props.onMoveShouldSetResponderCapture).toBe("function");
    expect(container.props.onStartShouldSetResponder?.({} as never)).toBeFalsy();
  });

  it("does not watch for the swipe when turned off", async () => {
    await render(
      <SwipeBackContainer enabled={false}>
        <Text>本文</Text>
      </SwipeBackContainer>
    );

    expect(screen.getByTestId("swipe-back-container").props.onMoveShouldSetResponderCapture).toBeUndefined();
  });

  it("takes a sideways move that starts at the left edge, and nothing else", () => {
    expect(isEdgeSwipeStart({ startX: 10, dx: 20, dy: 3 }, 28)).toBe(true);
    // a tap or a tiny wobble on the arrow is not a swipe
    expect(isEdgeSwipeStart({ startX: 10, dx: 2, dy: 1 }, 28)).toBe(false);
    // starting away from the edge (scrolling a row sideways) is not a swipe back
    expect(isEdgeSwipeStart({ startX: 120, dx: 40, dy: 0 }, 28)).toBe(false);
    // mostly vertical: scrolling the page
    expect(isEdgeSwipeStart({ startX: 10, dx: 10, dy: 30 }, 28)).toBe(false);
    // towards the left
    expect(isEdgeSwipeStart({ startX: 10, dx: -20, dy: 0 }, 28)).toBe(false);
  });

  it("goes back only after a long enough or fast enough swipe", () => {
    expect(shouldCompleteSwipeBack({ dx: 80, vx: 0.1 })).toBe(true);
    expect(shouldCompleteSwipeBack({ dx: 30, vx: 0.9 })).toBe(true);
    expect(shouldCompleteSwipeBack({ dx: 30, vx: 0.1 })).toBe(false);
  });

  it("ignores a sideways drag that starts in the middle of the page (a slider, a sideways list)", async () => {
    await render(
      <SwipeBackContainer enabled>
        <Text>本文</Text>
      </SwipeBackContainer>
    );
    const container = screen.getByTestId("swipe-back-container");

    container.props.onStartShouldSetResponderCapture(touchEvent(200, 200, 1));
    expect(container.props.onMoveShouldSetResponderCapture(touchEvent(200, 290, 2))).toBe(false);
  });

  it("takes a drag that starts at the left edge, and goes back once it is long enough", async () => {
    (goBack as jest.Mock).mockClear();
    await render(
      <SwipeBackContainer enabled>
        <Text>本文</Text>
      </SwipeBackContainer>
    );
    const container = screen.getByTestId("swipe-back-container");

    container.props.onStartShouldSetResponderCapture(touchEvent(8, 8, 1));
    expect(container.props.onMoveShouldSetResponderCapture(touchEvent(8, 30, 2))).toBe(true);
    container.props.onResponderGrant(touchEvent(8, 30, 2));
    container.props.onResponderMove(touchEvent(8, 120, 3));
    container.props.onResponderRelease(touchEvent(8, 120, 4));
    expect(goBack).toHaveBeenCalledTimes(1);
  });
});

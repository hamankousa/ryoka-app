import { render, screen } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";

jest.mock("../../src/ui/navigation/goBack", () => ({ goBack: jest.fn() }));

import { isEdgeSwipeStart, shouldCompleteSwipeBack, SwipeBackContainer } from "../../src/ui/navigation/SwipeBackContainer";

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
    expect(isEdgeSwipeStart({ x0: 10, dx: 20, dy: 3 }, 28)).toBe(true);
    // a tap or a tiny wobble on the arrow is not a swipe
    expect(isEdgeSwipeStart({ x0: 10, dx: 2, dy: 1 }, 28)).toBe(false);
    // starting away from the edge (scrolling a row sideways) is not a swipe back
    expect(isEdgeSwipeStart({ x0: 120, dx: 40, dy: 0 }, 28)).toBe(false);
    // mostly vertical: scrolling the page
    expect(isEdgeSwipeStart({ x0: 10, dx: 10, dy: 30 }, 28)).toBe(false);
    // towards the left
    expect(isEdgeSwipeStart({ x0: 10, dx: -20, dy: 0 }, 28)).toBe(false);
  });

  it("goes back only after a long enough or fast enough swipe", () => {
    expect(shouldCompleteSwipeBack({ dx: 80, vx: 0.1 })).toBe(true);
    expect(shouldCompleteSwipeBack({ dx: 30, vx: 0.9 })).toBe(true);
    expect(shouldCompleteSwipeBack({ dx: 30, vx: 0.1 })).toBe(false);
  });
});

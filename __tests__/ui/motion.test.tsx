import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { PlayingBars } from "../../src/ui/motion/PlayingBars";
import { PlayRipple } from "../../src/ui/motion/PlayRipple";

function barStyles() {
  // the mark is hidden from screen readers (the row already says which song is playing)
  const bars = screen.getByTestId("bars", { includeHiddenElements: true });
  return bars.children.map((bar) => StyleSheet.flatten(typeof bar === "string" ? {} : bar.props.style));
}

describe("PlayingBars", () => {
  it("dances while playing and flattens to dots while paused", async () => {
    const view = await render(<PlayingBars testID="bars" playing color="#000" />);
    expect(barStyles()).toHaveLength(4);
    for (const style of barStyles()) {
      expect(style).toMatchObject({ animationIterationCount: "infinite" });
    }

    await view.rerender(<PlayingBars testID="bars" playing={false} color="#000" />);
    for (const style of barStyles()) {
      expect(style).not.toHaveProperty("animationName");
      expect(style).toMatchObject({ transform: [{ scaleY: 0.22 }] });
    }
  });
});

describe("PlayRipple", () => {
  it("shows a ring only when playback starts", async () => {
    const view = await render(<PlayRipple isPlaying color="#fff" size={72} />);
    // already playing when the screen opened: nothing started here
    expect(view.toJSON()).toBeNull();

    await view.rerender(<PlayRipple isPlaying={false} color="#fff" size={72} />);
    expect(view.toJSON()).toBeNull();

    await view.rerender(<PlayRipple isPlaying color="#fff" size={72} />);
    expect(view.toJSON()).not.toBeNull();
  });
});

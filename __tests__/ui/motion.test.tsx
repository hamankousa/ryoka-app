import { render, screen } from "@testing-library/react-native";

import { PlayingBars } from "../../src/ui/motion/PlayingBars";
import { PlayRipple } from "../../src/ui/motion/PlayRipple";

function bars(mode: "dancing" | "still" | "paused") {
  // the mark is hidden from screen readers (the row already says which song is playing)
  return screen.queryAllByTestId(`playing-bar-${mode}`, { includeHiddenElements: true });
}

describe("PlayingBars", () => {
  it("dances while playing and flattens to dots while paused", async () => {
    const view = await render(<PlayingBars testID="bars" playing color="#000" />);
    expect(bars("dancing")).toHaveLength(4);

    await view.rerender(<PlayingBars testID="bars" playing={false} color="#000" />);
    expect(bars("dancing")).toHaveLength(0);
    expect(bars("paused")).toHaveLength(4);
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

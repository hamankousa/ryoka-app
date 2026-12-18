import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({ router: { replace: (href: string) => mockReplace(href) } }));
// the layouts are only checked for what they export; their players are not needed
jest.mock("../../src/ui/player/GlobalMiniPlayer", () => ({ GlobalMiniPlayer: () => null }));

import { AppErrorFallback } from "../../src/ui/system/AppErrorFallback";

describe("AppErrorFallback (ErrorBoundary of the layouts)", () => {
  beforeEach(() => mockReplace.mockReset());

  it("says in Japanese that something went wrong and offers to try again", async () => {
    const retry = jest.fn(async () => {});
    await render(<AppErrorFallback error={new Error("Cannot read properties of undefined")} retry={retry} />);

    expect(screen.getByText("問題が起きました")).toBeTruthy();
    // the developer's English message is not shown to the person
    expect(screen.queryByText(/Cannot read/)).toBeNull();

    await fireEvent.press(screen.getByTestId("app-error-retry"));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("can go home and draw again", async () => {
    const retry = jest.fn(async () => {});
    await render(<AppErrorFallback error={new Error("x")} retry={retry} />);

    await fireEvent.press(screen.getByTestId("app-error-home"));

    expect(mockReplace).toHaveBeenCalledWith("/home");
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("is what both layouts show when a screen throws", () => {
    const root = require("../../app/_layout");
    const tabs = require("../../app/(tabs)/_layout");
    expect(root.ErrorBoundary).toBe(AppErrorFallback);
    expect(tabs.ErrorBoundary).toBe(AppErrorFallback);
  });

  it("replaces a screen that throws while drawing (through expo-router's boundary)", async () => {
    const { Try } = require("expo-router/build/views/Try");
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    function Broken(): never {
      throw new Error("boom");
    }
    await render(
      <Try catch={AppErrorFallback}>
        <Broken />
        <Text>never shown</Text>
      </Try>
    );
    spy.mockRestore();

    expect(screen.getByText("問題が起きました")).toBeTruthy();
  });
});

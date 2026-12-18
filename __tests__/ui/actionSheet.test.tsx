import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Animated } from "react-native";

jest.mock("../../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    palette: {
      screenBackground: "#F2F2F7",
      surfaceBackground: "#FFFFFF",
      separator: "#C6C6C8",
      textPrimary: "#000",
      textSecondary: "#666",
      textTertiary: "#999",
      accent: "#007AFF",
      danger: "#FF3B30",
      scrim: "rgba(0,0,0,0.4)",
      pressedBackground: "#DDD",
    },
  }),
}));

import { ActionSheet } from "../../src/ui/ios/ActionSheet";

type End = (result: { finished: boolean }) => void;

/** Springs that only end when the test says so, the way a real one can be cut short. */
let springs: Array<{ toValue: number; end: End | undefined }> = [];

beforeEach(() => {
  springs = [];
  jest.spyOn(Animated, "spring").mockImplementation(((_value: unknown, config: { toValue: number }) => {
    const spring = { toValue: config.toValue, end: undefined as End | undefined };
    springs.push(spring);
    return {
      start: (end?: End) => {
        spring.end = end;
      },
      stop: () => {},
      reset: () => {},
    };
  }) as never);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function lastSpring() {
  return springs[springs.length - 1];
}

function renderSheet(props: Partial<React.ComponentProps<typeof ActionSheet>> = {}) {
  const onClose = jest.fn();
  const first = jest.fn();
  const second = jest.fn();
  const element = (visible: boolean) => (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      testID="sheet"
      title="曲"
      groups={[
        [
          { key: "a", label: "外す", testID: "action-a", onPress: first },
          { key: "b", label: "別の操作", testID: "action-b", onPress: second },
        ],
      ]}
      {...props}
    />
  );
  return { onClose, first, second, element };
}

describe("ActionSheet", () => {
  it("still closes when the closing slide is stopped halfway (e.g. the sheet is grabbed)", async () => {
    const { onClose, element } = renderSheet();
    await render(element(true));

    await fireEvent.press(screen.getByTestId("sheet-cancel"));
    const closingSpring = lastSpring();
    expect(closingSpring.toValue).toBeGreaterThan(0);

    await act(async () => closingSpring.end?.({ finished: false }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("sheet")).toBeNull();
  });

  it("ignores every button while it slides away, so a second tap does nothing", async () => {
    const { onClose, first, second, element } = renderSheet();
    await render(element(true));

    await fireEvent.press(screen.getByTestId("action-a"));
    expect(first).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sheet").props.pointerEvents).toBe("none");

    await fireEvent.press(screen.getByTestId("action-a"));
    await fireEvent.press(screen.getByTestId("action-b"));
    await fireEvent.press(screen.getByTestId("sheet-cancel"));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    await act(async () => lastSpring().end?.({ finished: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("goes away at once when the parent hides it while it is closing, and reports the close once", async () => {
    const { onClose, element } = renderSheet();
    const view = await render(element(true));

    await fireEvent.press(screen.getByTestId("sheet-cancel"));
    const closingSpring = lastSpring();
    await view.rerender(element(false));

    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);

    // the slide's late end must not report the close a second time
    await act(async () => closingSpring.end?.({ finished: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("goes away when the parent hides it while it is still opening", async () => {
    const { onClose, element } = renderSheet();
    const view = await render(element(true));

    await view.rerender(element(false));

    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens again normally after being closed, and an old slide ending does not close it", async () => {
    const { onClose, first, element } = renderSheet();
    const view = await render(element(true));

    await fireEvent.press(screen.getByTestId("sheet-cancel"));
    const oldClosing = lastSpring();
    await view.rerender(element(false));
    await view.rerender(element(true));

    await act(async () => oldClosing.end?.({ finished: false }));
    expect(screen.getByTestId("sheet")).toBeTruthy();
    expect(screen.getByTestId("sheet").props.pointerEvents).toBe("auto");

    await fireEvent.press(screen.getByTestId("action-a"));
    expect(first).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

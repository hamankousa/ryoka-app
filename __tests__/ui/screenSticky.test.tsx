import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

jest.mock("../../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => ({
    palette: {
      screenBackground: "#F2F2F7",
      surfaceBackground: "#FFFFFF",
      separator: "#C6C6C8",
      textPrimary: "#000",
      textSecondary: "#666",
      accent: "#007AFF",
    },
    settings: { liquidGlassEnabled: false },
  }),
}));

import { Screen } from "../../src/ui/ios/Screen";

describe("Screen", () => {
  it("keeps the sticky row (the era buttons) as a sticky header right after the large title", async () => {
    await render(
      <Screen title="曲一覧" stickyHeader={<Text>年代ボタン</Text>} testID="page">
        <Text>本文</Text>
      </Screen>
    );

    expect(screen.getByText("年代ボタン")).toBeTruthy();
    expect(screen.getByTestId("screen-sticky-header")).toBeTruthy();
    // the scroll view holds the large title (0), then the sticky row (1), then the page
    const found: unknown[] = [];
    const walk = (node: unknown) => {
      if (!node || typeof node !== "object") {
        return;
      }
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      const { props, children } = node as { props?: Record<string, unknown>; children?: unknown };
      if (props?.stickyHeaderIndices) {
        found.push(props.stickyHeaderIndices);
      }
      walk(children);
    };
    walk(screen.toJSON());
    expect(found).toEqual([[1]]);
  });

  it("has no sticky header when none is given (and renders outside the tabs without throwing)", async () => {
    await render(
      <Screen title="ライブラリ">
        <Text>本文</Text>
      </Screen>
    );

    expect(screen.queryByTestId("screen-sticky-header")).toBeNull();
    expect(screen.getByText("本文")).toBeTruthy();
  });
});

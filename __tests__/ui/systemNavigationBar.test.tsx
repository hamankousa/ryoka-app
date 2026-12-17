import { renderHook } from "@testing-library/react-native";

const mockSetDark = jest.fn(async (_dark: boolean) => {});
jest.mock("../../modules/ryoka-system-ui", () => ({
  __esModule: true,
  default: { setNavigationBarDark: (dark: boolean) => mockSetDark(dark) },
}));

import { Platform } from "react-native";

import { useSystemNavigationBar } from "../../src/ui/system/useSystemNavigationBar";

describe("useSystemNavigationBar", () => {
  const originalOS = Platform.OS;
  beforeAll(() => {
    Object.defineProperty(Platform, "OS", { configurable: true, get: () => "android" });
  });
  afterAll(() => {
    Object.defineProperty(Platform, "OS", { configurable: true, get: () => originalOS });
  });

  it("tells Android the theme, and again whenever it changes", async () => {
    const { rerender } = await renderHook(({ dark }: { dark: boolean }) => useSystemNavigationBar(dark), {
      initialProps: { dark: false },
    });
    expect(mockSetDark).toHaveBeenLastCalledWith(false);

    await rerender({ dark: true });
    expect(mockSetDark).toHaveBeenLastCalledWith(true);
    expect(mockSetDark).toHaveBeenCalledTimes(2);
  });
});

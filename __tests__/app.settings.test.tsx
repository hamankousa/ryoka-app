import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";

import SettingsScreen from "../app/(tabs)/settings";

const setThemeMode = jest.fn();
const setLiquidGlassEnabled = jest.fn();
const setFilterAutoCollapseEnabled = jest.fn();
const setMidiGuideLookAheadSec = jest.fn();
const setNoteNaming = jest.fn();
const setAppFont = jest.fn();
const setLyricsFont = jest.fn();
const setTextSize = jest.fn();
const mockUseAppSettings = jest.fn();

jest.mock("../src/features/settings/SettingsContext", () => ({
  useAppSettings: () => mockUseAppSettings(),
}));

jest.mock("../src/features/songs/loadSongs", () => ({
  loadSongs: jest.fn(async () => ({
    version: "2026.02.17",
    songs: [{ id: "m45", title: "都ぞ弥生", updatedAt: "2026-02-17T00:00:00Z" }],
  })),
}));

function baseContext(loaded = true) {
  return {
    settings: {
      themeMode: "system" as const,
      liquidGlassEnabled: false,
      filterAutoCollapseEnabled: false,
      midiGuideLookAheadSec: 5 as const,
      noteNaming: "solfa" as const,
      appFont: "biz-gothic" as const,
      lyricsFont: "biz-mincho" as const,
      textSize: "auto" as const,
    },
    resolvedTheme: "light" as const,
    palette: {
      screenBackground: "#F8FAFC",
      surfaceBackground: "#FFFFFF",
      surfaceStrong: "#EEF2FF",
      border: "#CBD5E1",
      textPrimary: "#0F172A",
      textSecondary: "#64748B",
      accent: "#2563EB",
      tabBackground: "#FFFFFF",
      tabBorder: "#CBD5E1",
      tabActive: "#0284C7",
      tabInactive: "#64748B",
      danger: "#B91C1C",
    },
    loaded,
    setThemeMode,
    setLiquidGlassEnabled,
    setFilterAutoCollapseEnabled,
    setMidiGuideLookAheadSec,
    setNoteNaming,
    setAppFont,
    setLyricsFont,
    setTextSize,
  };
}

describe("SettingsScreen", () => {
  beforeEach(() => {
    setThemeMode.mockReset();
    setLiquidGlassEnabled.mockReset();
    setFilterAutoCollapseEnabled.mockReset();
    setMidiGuideLookAheadSec.mockReset();
    mockUseAppSettings.mockReturnValue(baseContext(true));
  });

  it("shows loading state until settings are available", async () => {
    mockUseAppSettings.mockReturnValue(baseContext(false));
    await render(<SettingsScreen />);
    expect(screen.getByText("設定を読み込み中...")).toBeTruthy();
    await waitFor(() => expect(require("../src/features/songs/loadSongs").loadSongs).toHaveBeenCalled());
  });

  it("updates settings via controls", async () => {
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByTestId("settings-theme-dark"));
    expect(setThemeMode).toHaveBeenCalledWith("dark");

    await fireEvent.press(screen.getByTestId("settings-text-size-small"));
    expect(setTextSize).toHaveBeenCalledWith("small");

    await fireEvent(screen.getByTestId("settings-liquid-glass-switch"), "valueChange", true);
    expect(setLiquidGlassEnabled).toHaveBeenCalledWith(true);

    await fireEvent.press(screen.getByTestId("settings-lookahead-8"));
    expect(setMidiGuideLookAheadSec).toHaveBeenCalledWith(8);

    await fireEvent.press(screen.getByTestId("settings-note-naming-iroha"));
    expect(setNoteNaming).toHaveBeenCalledWith("iroha");
    await screen.findByText("2026.02.17");
  });

  it("lets the user pick the app and lyrics fonts", async () => {
    await render(<SettingsScreen />);
    expect(screen.getByText("BIZ UDPゴシック")).toBeTruthy();
    expect(screen.getByText("BIZ UDP明朝")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("settings-app-font"));
    await fireEvent.press(screen.getByTestId("settings-font-option-system"));
    expect(setAppFont).toHaveBeenCalledWith("system");

    // the sheet closes with an animation: open it again only once it is gone
    await waitFor(() => expect(screen.queryByTestId("settings-font-sheet")).toBeNull());

    await fireEvent.press(screen.getByTestId("settings-lyrics-font"));
    await fireEvent.press(screen.getByTestId("settings-font-option-zen-maru"));
    expect(setLyricsFont).toHaveBeenCalledWith("zen-maru");
    await waitFor(() => expect(require("../src/features/songs/loadSongs").loadSongs).toHaveBeenCalled());
  });

  it("no longer offers the filter auto-collapse switch (search has no pinned filter panel)", async () => {
    await render(<SettingsScreen />);
    await screen.findByText("2026.02.17");
    expect(screen.queryByTestId("settings-filter-auto-collapse-switch")).toBeNull();
  });

  it("shows app info and opens the GitHub repositories", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await render(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText("2026.02.17")).toBeTruthy();
    });
    expect(screen.getByText("このアプリについて")).toBeTruthy();
    expect(screen.getByText("Expo Router + Domain/Feature/Infra/UI 分割")).toBeTruthy();
    expect(screen.getByText("法務情報")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("settings-repo-ryoka-content"));
    expect(openURL).toHaveBeenCalledWith("https://github.com/hamankousa/ryoka-content");
    openURL.mockRestore();
  });
});

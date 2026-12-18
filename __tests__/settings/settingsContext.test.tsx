import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";

import { defaultAppSettings } from "../../src/domain/appSettings";

const mockLoad = jest.fn();
const mockSave = jest.fn();

jest.mock("../../src/features/settings/settingsRepository", () => ({
  loadAppSettings: () => mockLoad(),
  saveAppSettings: (settings: unknown) => mockSave(settings),
}));

import { AppSettingsProvider, useAppSettings } from "../../src/features/settings/SettingsContext";

function Probe() {
  const { settings, loaded, setThemeMode } = useAppSettings();
  return (
    <>
      <Text testID="state">{`${loaded ? "loaded" : "loading"}:${settings.themeMode}:${settings.textSize}:${settings.liquidGlassEnabled}`}</Text>
      <Pressable testID="dark" onPress={() => setThemeMode("dark")} />
    </>
  );
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

describe("AppSettingsProvider", () => {
  beforeEach(() => {
    mockLoad.mockReset();
    mockSave.mockReset();
    mockSave.mockResolvedValue(undefined);
  });

  it("finishes loading with the defaults when the stored settings cannot be read", async () => {
    const reading = deferred<never>();
    mockLoad.mockReturnValue(reading.promise);
    await render(
      <AppSettingsProvider>
        <Probe />
      </AppSettingsProvider>
    );

    await act(async () => reading.reject(new Error("storage denied")));

    expect(screen.getByTestId("state").props.children).toBe(
      `loaded:${defaultAppSettings.themeMode}:${defaultAppSettings.textSize}:${defaultAppSettings.liquidGlassEnabled}`
    );
  });

  it("keeps a change made before loading finished, on top of the other stored settings", async () => {
    const reading = deferred<typeof defaultAppSettings>();
    mockLoad.mockReturnValue(reading.promise);
    await render(
      <AppSettingsProvider>
        <Probe />
      </AppSettingsProvider>
    );

    await fireEvent.press(screen.getByTestId("dark"));
    // nothing is written before the stored settings are known
    expect(mockSave).not.toHaveBeenCalled();

    const stored = { ...defaultAppSettings, themeMode: "light" as const, textSize: "large" as const, liquidGlassEnabled: true };
    await act(async () => reading.resolve(stored));

    expect(screen.getByTestId("state").props.children).toBe("loaded:dark:large:true");
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith({ ...stored, themeMode: "dark" });
  });

  it("keeps working when saving fails", async () => {
    mockLoad.mockResolvedValue(defaultAppSettings);
    mockSave.mockRejectedValue(new Error("quota"));
    await render(
      <AppSettingsProvider>
        <Probe />
      </AppSettingsProvider>
    );
    await act(async () => {});

    await fireEvent.press(screen.getByTestId("dark"));
    await act(async () => {});

    expect(screen.getByTestId("state").props.children).toContain("loaded:dark");
  });
});

describe("loadAppSettings", () => {
  it("returns the defaults when storage refuses to be read", async () => {
    const { loadAppSettings: realLoad } = jest.requireActual("../../src/features/settings/settingsRepository");
    const storage = {
      getItem: async () => {
        throw new Error("SecurityError");
      },
      setItem: async () => {},
    };
    await expect(realLoad(storage)).resolves.toEqual(defaultAppSettings);
  });
});

import { ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useColorScheme } from "react-native";

import {
  AppFontKey,
  AppSettings,
  AppThemeMode,
  defaultAppSettings,
  MidiGuideLookAheadSec,
  resolveThemeMode,
  TextSize,
} from "../../domain/appSettings";
import { NoteNaming } from "../../domain/noteNames";
import { getThemePalette } from "../../domain/themePalette";
import { loadAppSettings, saveAppSettings } from "./settingsRepository";

type SettingsContextValue = {
  settings: AppSettings;
  resolvedTheme: "light" | "dark";
  palette: ReturnType<typeof getThemePalette>;
  loaded: boolean;
  setThemeMode: (mode: AppThemeMode) => void;
  setLiquidGlassEnabled: (enabled: boolean) => void;
  setFilterAutoCollapseEnabled: (enabled: boolean) => void;
  setMidiGuideLookAheadSec: (seconds: MidiGuideLookAheadSec) => void;
  setNoteNaming: (naming: NoteNaming) => void;
  setAppFont: (font: AppFontKey) => void;
  setLyricsFont: (font: AppFontKey) => void;
  setTextSize: (size: TextSize) => void;
};

const noop = () => {};

const defaultResolvedTheme = resolveThemeMode(defaultAppSettings.themeMode, "light");
const defaultContextValue: SettingsContextValue = {
  settings: defaultAppSettings,
  resolvedTheme: defaultResolvedTheme,
  palette: getThemePalette(defaultResolvedTheme),
  loaded: false,
  setThemeMode: noop,
  setLiquidGlassEnabled: noop,
  setFilterAutoCollapseEnabled: noop,
  setMidiGuideLookAheadSec: noop,
  setNoteNaming: noop,
  setAppFont: noop,
  setLyricsFont: noop,
  setTextSize: noop,
};

const SettingsContext = createContext<SettingsContextValue>(defaultContextValue);

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const systemTheme = useColorScheme();
  const [settings, setSettings] = useState<AppSettings>(defaultAppSettings);
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef<AppSettings>(defaultAppSettings);
  const loadedRef = useRef(false);
  // Changes made before the stored settings have been read: applied on top of them once read,
  // so an early change neither gets lost nor wipes out the other stored settings.
  const earlyChangesRef = useRef<Partial<AppSettings>>({});
  // Saves run one after another, so an older save never lands after a newer one.
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  const persist = useCallback((next: AppSettings) => {
    saveChainRef.current = saveChainRef.current
      .then(() => saveAppSettings(next))
      .catch(() => {
        // storage refused (e.g. a browser that blocks it): the settings still work until closed
      });
  }, []);

  useEffect(() => {
    let mounted = true;
    async function run() {
      let stored = defaultAppSettings;
      try {
        stored = await loadAppSettings();
      } catch {
        // storage could not be read: carry on with the defaults instead of loading forever
      }
      if (!mounted) {
        return;
      }
      const earlyChanges = earlyChangesRef.current;
      earlyChangesRef.current = {};
      const next = { ...stored, ...earlyChanges };
      settingsRef.current = next;
      loadedRef.current = true;
      setSettings(next);
      setLoaded(true);
      if (Object.keys(earlyChanges).length > 0) {
        persist(next);
      }
    }
    void run();
    return () => {
      mounted = false;
    };
  }, [persist]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      if (!loadedRef.current) {
        earlyChangesRef.current = { ...earlyChangesRef.current, ...patch };
        return;
      }
      persist(next);
    },
    [persist]
  );

  const resolvedTheme = resolveThemeMode(
    settings.themeMode,
    systemTheme === "dark" || systemTheme === "light" ? systemTheme : null,
  );
  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      resolvedTheme,
      palette: getThemePalette(resolvedTheme),
      loaded,
      setThemeMode: (mode) => updateSettings({ themeMode: mode }),
      setLiquidGlassEnabled: (enabled) => updateSettings({ liquidGlassEnabled: enabled }),
      setFilterAutoCollapseEnabled: (enabled) => updateSettings({ filterAutoCollapseEnabled: enabled }),
      setMidiGuideLookAheadSec: (seconds) => updateSettings({ midiGuideLookAheadSec: seconds }),
      setNoteNaming: (naming) => updateSettings({ noteNaming: naming }),
      setAppFont: (font) => updateSettings({ appFont: font }),
      setLyricsFont: (font) => updateSettings({ lyricsFont: font }),
      setTextSize: (size) => updateSettings({ textSize: size }),
    }),
    [loaded, resolvedTheme, settings, updateSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useAppSettings() {
  return useContext(SettingsContext);
}

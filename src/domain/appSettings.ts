import { APP_FONT_KEYS, AppFontKey, isAppFontKey } from "./appFonts";
import { NOTE_NAMINGS, NoteNaming } from "./noteNames";
import { DEFAULT_TEXT_SIZE, TextSize, isTextSize } from "./textScale";

export { APP_FONT_KEYS };
export type { AppFontKey, TextSize };

export const APP_THEME_MODES = ["system", "light", "dark"] as const;
export type AppThemeMode = (typeof APP_THEME_MODES)[number];
export type ResolvedThemeMode = "light" | "dark";

export const MIDI_GUIDE_LOOKAHEAD_OPTIONS = [3, 5, 8] as const;
export type MidiGuideLookAheadSec = (typeof MIDI_GUIDE_LOOKAHEAD_OPTIONS)[number];

export type AppSettings = {
  themeMode: AppThemeMode;
  liquidGlassEnabled: boolean;
  filterAutoCollapseEnabled: boolean;
  midiGuideLookAheadSec: MidiGuideLookAheadSec;
  /** How the notes of the melody are named in the 音程 panel. */
  noteNaming: NoteNaming;
  /** Font for the whole app. */
  appFont: AppFontKey;
  /** Font for lyrics. */
  lyricsFont: AppFontKey;
  /** Text size; "auto" is a little smaller in a web browser. */
  textSize: TextSize;
};

export const defaultAppSettings: AppSettings = {
  themeMode: "system",
  liquidGlassEnabled: false,
  filterAutoCollapseEnabled: false,
  midiGuideLookAheadSec: 5,
  noteNaming: "solfa",
  appFont: "biz-gothic",
  lyricsFont: "biz-mincho",
  textSize: DEFAULT_TEXT_SIZE,
};

function isThemeMode(value: unknown): value is AppThemeMode {
  return typeof value === "string" && (APP_THEME_MODES as readonly string[]).includes(value);
}

function isLookAheadSec(value: unknown): value is MidiGuideLookAheadSec {
  return typeof value === "number" && (MIDI_GUIDE_LOOKAHEAD_OPTIONS as readonly number[]).includes(value);
}

function isNoteNaming(value: unknown): value is NoteNaming {
  return typeof value === "string" && (NOTE_NAMINGS as readonly string[]).includes(value);
}

export function normalizeAppSettings(input: unknown): AppSettings {
  const record = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return {
    themeMode: isThemeMode(record.themeMode) ? record.themeMode : defaultAppSettings.themeMode,
    liquidGlassEnabled:
      typeof record.liquidGlassEnabled === "boolean"
        ? record.liquidGlassEnabled
        : defaultAppSettings.liquidGlassEnabled,
    filterAutoCollapseEnabled:
      typeof record.filterAutoCollapseEnabled === "boolean"
        ? record.filterAutoCollapseEnabled
        : defaultAppSettings.filterAutoCollapseEnabled,
    midiGuideLookAheadSec: isLookAheadSec(record.midiGuideLookAheadSec)
      ? record.midiGuideLookAheadSec
      : defaultAppSettings.midiGuideLookAheadSec,
    noteNaming: isNoteNaming(record.noteNaming) ? record.noteNaming : defaultAppSettings.noteNaming,
    appFont: isAppFontKey(record.appFont) ? record.appFont : defaultAppSettings.appFont,
    lyricsFont: isAppFontKey(record.lyricsFont) ? record.lyricsFont : defaultAppSettings.lyricsFont,
    textSize: isTextSize(record.textSize) ? record.textSize : defaultAppSettings.textSize,
  };
}

export function resolveThemeMode(
  themeMode: AppThemeMode,
  systemTheme: "light" | "dark" | null | undefined
): ResolvedThemeMode {
  if (themeMode === "dark") {
    return "dark";
  }
  if (themeMode === "light") {
    return "light";
  }
  return systemTheme === "dark" ? "dark" : "light";
}

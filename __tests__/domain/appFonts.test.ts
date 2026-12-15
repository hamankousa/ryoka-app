import { APP_FONT_KEYS, defaultAppSettings, normalizeAppSettings } from "../../src/domain/appSettings";
import { resolveFontFamily } from "../../src/domain/appFonts";

describe("app font settings", () => {
  it("defaults to BIZ UDPゴシック for UI and BIZ UDP明朝 for lyrics", () => {
    expect(defaultAppSettings.appFont).toBe("biz-gothic");
    expect(defaultAppSettings.lyricsFont).toBe("biz-mincho");
  });

  it("accepts known fonts and falls back for unknown ones", () => {
    expect(normalizeAppSettings({ appFont: "zen-maru", lyricsFont: "system" })).toMatchObject({
      appFont: "zen-maru",
      lyricsFont: "system",
    });
    expect(normalizeAppSettings({ appFont: "comic-sans", lyricsFont: 3 })).toMatchObject({
      appFont: "biz-gothic",
      lyricsFont: "biz-mincho",
    });
    expect(APP_FONT_KEYS).toEqual(["biz-gothic", "biz-mincho", "zen-maru", "system"]);
  });

  it("picks the bold file for semibold and heavier text", () => {
    expect(resolveFontFamily("biz-gothic", "400")).toBe("BIZUDPGothic_400Regular");
    expect(resolveFontFamily("biz-gothic", "500")).toBe("BIZUDPGothic_400Regular");
    expect(resolveFontFamily("biz-gothic", "600")).toBe("BIZUDPGothic_700Bold");
    expect(resolveFontFamily("biz-gothic", "bold")).toBe("BIZUDPGothic_700Bold");
    expect(resolveFontFamily("zen-maru", undefined)).toBe("ZenMaruGothic_400Regular");
  });

  it("uses the device font when 'system' is chosen", () => {
    expect(resolveFontFamily("system", "700")).toBeUndefined();
  });
});

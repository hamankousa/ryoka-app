import { resolveTextScale, scaleTextStyle } from "../../src/domain/textScale";

describe("text size", () => {
  it("keeps phone apps at the normal size and shrinks the web by default", () => {
    expect(resolveTextScale("auto", "ios", 390)).toBe(1);
    expect(resolveTextScale("auto", "web", 1280)).toBeLessThan(resolveTextScale("auto", "web", 390));
    expect(resolveTextScale("auto", "web", 390)).toBeLessThan(1);
  });

  it("uses the chosen size everywhere when not automatic", () => {
    expect(resolveTextScale("standard", "web", 1280)).toBe(1);
    expect(resolveTextScale("large", "ios", 390)).toBeGreaterThan(1);
    expect(resolveTextScale("small", "android", 390)).toBeLessThan(1);
  });

  it("scales size and line height together, never below a readable minimum", () => {
    expect(scaleTextStyle({ fontSize: 20, lineHeight: 25 }, 0.85)).toEqual({ fontSize: 17, lineHeight: 21.3 });
    expect(scaleTextStyle({ fontSize: 10 }, 0.85)).toEqual({ fontSize: 10 });
    expect(scaleTextStyle({ fontSize: 17 }, 1)).toBeNull();
    expect(scaleTextStyle({ color: "red" } as { fontSize?: number }, 0.9)).toBeNull();
  });
});

describe("text size setting", () => {
  it("defaults to automatic and ignores unknown values", () => {
    const { defaultAppSettings, normalizeAppSettings } = require("../../src/domain/appSettings");
    expect(defaultAppSettings.textSize).toBe("auto");
    expect(normalizeAppSettings({ textSize: "large" }).textSize).toBe("large");
    expect(normalizeAppSettings({ textSize: "huge" }).textSize).toBe("auto");
  });
});

import { mixHex, withAlpha } from "../../src/domain/color";

describe("color helpers", () => {
  it("mixes two hex colors", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(mixHex("#5856D6", "#000000", 0)).toBe("#5856D6");
    expect(mixHex("#5856D6", "#000000", 1)).toBe("#000000");
  });

  it("adds alpha to a hex color", () => {
    expect(withAlpha("#FF0000", 0.5)).toBe("rgba(255,0,0,0.5)");
    expect(withAlpha("#F00", 1)).toBe("rgba(255,0,0,1)");
  });
});

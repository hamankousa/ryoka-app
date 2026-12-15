import { clampZoom, offsetKeepingFocus, pinchZoom, stepZoom, touchDistance } from "../../src/domain/zoomView";

describe("score zoom", () => {
  it("stays between fitting the width and four times larger", () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it("steps up and down with the buttons", () => {
    expect(stepZoom(1, 1)).toBe(1.5);
    expect(stepZoom(1.7, 1)).toBe(2);
    expect(stepZoom(4, 1)).toBe(4);
    expect(stepZoom(2, -1)).toBe(1.5);
    expect(stepZoom(1, -1)).toBe(1);
  });

  it("follows the fingers when pinching", () => {
    expect(touchDistance({ pageX: 0, pageY: 0 }, { pageX: 30, pageY: 40 })).toBe(50);
    expect(pinchZoom(1, 100, 200)).toBe(2);
    expect(pinchZoom(2, 100, 50)).toBe(1);
    expect(pinchZoom(1, 0, 50)).toBe(1);
  });

  it("keeps the spot under the fingers in place", () => {
    // looking at x = 100..300 (centre 200) at 1x; at 2x the centre is 400, so the view starts at 300
    expect(offsetKeepingFocus(100, 100, 1, 2)).toBe(300);
    expect(offsetKeepingFocus(0, 10, 2, 1)).toBe(0);
    // a centred page (margin 100 on each side of a 720 page in a 920 view) zoomed to 2x from its middle
    expect(offsetKeepingFocus(0, 460, 1, 2, 100, 0)).toBe(260);
  });
});

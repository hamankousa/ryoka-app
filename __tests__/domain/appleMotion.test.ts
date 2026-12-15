import {
  appleSpring,
  projectMomentum,
  rubberband,
  shouldDismissByProjection,
} from "../../src/domain/appleMotion";

describe("appleMotion", () => {
  it("converts Apple's response/dampingRatio into mass-spring-damper values", () => {
    const spring = appleSpring(0.4, 1);
    // stiffness = (2π / response)^2, damping = 4π·ratio / response (mass 1)
    expect(spring.mass).toBe(1);
    expect(spring.stiffness).toBeCloseTo(246.74, 1);
    expect(spring.damping).toBeCloseTo(31.42, 1);
  });

  it("lower damping ratio gives a bouncier (less damped) spring", () => {
    expect(appleSpring(0.3, 0.8).damping).toBeLessThan(appleSpring(0.3, 1).damping);
  });

  it("projects where a flick would come to rest (Apple's exponential decay)", () => {
    // 1000 px/s with 0.998 deceleration → 1 * 0.998 / 0.002 = 499
    expect(projectMomentum(1000)).toBeCloseTo(499, 0);
    expect(projectMomentum(-1000)).toBeCloseTo(-499, 0);
    expect(projectMomentum(0)).toBe(0);
  });

  it("rubber-bands past a boundary with growing resistance", () => {
    expect(rubberband(0, 400)).toBe(0);
    const small = rubberband(50, 400);
    const large = rubberband(500, 400);
    expect(small).toBeLessThan(50);
    expect(large).toBeLessThan(500);
    expect(large / 500).toBeLessThan(small / 50);
    expect(rubberband(-50, 400)).toBeCloseTo(-small, 5);
  });

  it("dismisses a sheet when the projected end passes half its height", () => {
    // slow drag that stops before half way stays open
    expect(shouldDismissByProjection({ translation: 120, velocity: 0, extent: 600 })).toBe(false);
    // dragged past half way
    expect(shouldDismissByProjection({ translation: 320, velocity: 0, extent: 600 })).toBe(true);
    // short but fast downward flick is projected past half way
    expect(shouldDismissByProjection({ translation: 60, velocity: 900, extent: 600 })).toBe(true);
    // upward flick cancels even after a long drag
    expect(shouldDismissByProjection({ translation: 320, velocity: -1500, extent: 600 })).toBe(false);
  });
});

import { Animated } from "react-native";

import {
  getSceneTransitionTimingForTest,
  noteBackNavigation,
  prepareSceneTransition,
  resetSceneTransitionForTest,
  resolveSceneTransitionKind,
  sceneTransitionOptions,
} from "../../src/ui/navigation/sceneTransition";

/** The style a page would get at the given progress (0 = shown, ±1 = away). */
function styleAt(routeName: string, progress: number) {
  const { sceneStyleInterpolator } = sceneTransitionOptions(routeName);
  const { sceneStyle } = sceneStyleInterpolator({ current: { progress: new Animated.Value(progress) } });
  const read = (node: unknown) => (node as { __getValue: () => number }).__getValue();
  return { opacity: read(sceneStyle.opacity), translateX: read(sceneStyle.transform[0].translateX) };
}

describe("sceneTransition", () => {
  beforeEach(() => resetSceneTransitionForTest());

  it("only fades between the main tabs", () => {
    expect(resolveSceneTransitionKind("home", "list", false)).toBe("tab");
    expect(resolveSceneTransitionKind("library", "search", true)).toBe("tab");

    const kind = prepareSceneTransition({ fromRoute: "home", toRoute: "list", width: 390, reduceMotion: false });
    expect(kind).toBe("tab");
    expect(styleAt("list", 1)).toEqual({ opacity: 0, translateX: 0 });
    expect(styleAt("list", 0.5)).toEqual({ opacity: 0.5, translateX: 0 });
    expect(styleAt("home", 0)).toEqual({ opacity: 1, translateX: 0 });
    expect(getSceneTransitionTimingForTest().duration).toBe(150);
  });

  it("slides a deeper page in from the right and the old one out to the left", () => {
    expect(resolveSceneTransitionKind("home", "song/[songId]", false)).toBe("push");
    expect(resolveSceneTransitionKind("song/[songId]", "lyrics/[songId]", false)).toBe("push");

    prepareSceneTransition({ fromRoute: "home", toRoute: "song/[songId]", width: 390, reduceMotion: false });
    // the arriving page starts a full screen to the right, fully opaque on its way in
    expect(styleAt("song/[songId]", 1).translateX).toBe(390);
    expect(styleAt("song/[songId]", 0.5)).toEqual({ opacity: 1, translateX: 195 });
    expect(styleAt("song/[songId]", 0)).toEqual({ opacity: 1, translateX: 0 });
    // the leaving page goes the other way and dims; the tab order (−1 here) must not matter
    expect(styleAt("home", -0.5).translateX).toBe(-195);
    expect(styleAt("home", -0.5).opacity).toBeLessThan(1);
    expect(styleAt("home", -1).opacity).toBe(0);
    expect(getSceneTransitionTimingForTest().duration).toBeGreaterThan(200);
  });

  it("slides back to the right when going up, or when 戻る was used", () => {
    expect(resolveSceneTransitionKind("lyrics/[songId]", "song/[songId]", false)).toBe("pop");
    expect(resolveSceneTransitionKind("settings", "home", false)).toBe("pop");
    // same depth: only a 戻る makes it a step back
    expect(resolveSceneTransitionKind("song/[songId]", "playlists", false)).toBe("push");
    expect(resolveSceneTransitionKind("song/[songId]", "playlists", true)).toBe("pop");

    prepareSceneTransition({ fromRoute: "song/[songId]", toRoute: "list", width: 390, reduceMotion: false });
    expect(styleAt("song/[songId]", 0.5).translateX).toBe(195);
    expect(styleAt("list", -0.5).translateX).toBe(-195);
  });

  it("uses a 戻る only for the page change right after it", () => {
    noteBackNavigation(1_000);
    const kind = prepareSceneTransition({
      fromRoute: "lyrics/[songId]",
      toRoute: "score/[songId]",
      width: 390,
      reduceMotion: false,
      nowMs: 1_050,
    });
    expect(kind).toBe("pop");
    // consumed: the next change at the same depth goes forward again
    expect(
      prepareSceneTransition({
        fromRoute: "score/[songId]",
        toRoute: "lyrics/[songId]",
        width: 390,
        reduceMotion: false,
        nowMs: 1_100,
      }),
    ).toBe("push");

    // a 戻る that changed no page (same screen, other song) must not colour a later change
    noteBackNavigation(5_000);
    expect(
      prepareSceneTransition({
        fromRoute: "lyrics/[songId]",
        toRoute: "score/[songId]",
        width: 390,
        reduceMotion: false,
        nowMs: 9_000,
      }),
    ).toBe("push");
  });

  it("moves only a little and cross-fades on wide screens", () => {
    prepareSceneTransition({ fromRoute: "home", toRoute: "settings", width: 1280, reduceMotion: false });
    expect(styleAt("settings", 1)).toEqual({ opacity: 0, translateX: 64 });
    expect(styleAt("home", -1)).toEqual({ opacity: 0, translateX: -64 });
  });

  it("only fades when the device asks for reduced motion", () => {
    const kind = prepareSceneTransition({ fromRoute: "home", toRoute: "settings", width: 390, reduceMotion: true });
    expect(kind).toBe("tab");
    expect(styleAt("settings", 0.5)).toEqual({ opacity: 0.5, translateX: 0 });
  });
});

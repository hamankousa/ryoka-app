import { Animated, Easing } from "react-native";

/**
 * How one page hands over to the next.
 *
 * Every page lives in one tab navigator (see app/(tabs)/_layout.tsx), so the navigator only
 * knows "this tab, then that tab". This module adds the missing sense of depth:
 *  - main tab ↔ main tab: a short cross-fade, nothing slides (they are used all day long)
 *  - into a deeper page (song, lyrics, settings…): the new page comes in from the right
 *  - back out: the page leaves to the right and the earlier one returns from the left
 *
 * The navigator animates one value per page ("progress": 0 = shown, ±1 = away) and asks each
 * page for its style. Whether a page is at +1 or −1 depends only on the order of the tabs, not
 * on where the user is going, so the direction is carried by two extra values per page that
 * are set just before each change: how far it sits when away (`offset`) and how much it fades
 * (`fade`).
 */
export type SceneTransitionKind = "tab" | "push" | "pop";

type SceneValues = { offset: Animated.Value; fade: Animated.Value };

/** 0 = main tab, 1 = opened from a tab, 2 = opened from a depth-1 page. */
const ROUTE_DEPTH: Record<string, number> = {
  settings: 1,
  playlists: 1,
  "song/[songId]": 1,
  legal: 2,
  "playlist/[playlistId]": 2,
  "lyrics/[songId]": 2,
  "score/[songId]": 2,
};

const TAB_FADE = { duration: 150, easing: Easing.linear };
/**
 * The curve of an iOS page push: starts at once, covers most of the way in the first third,
 * then settles. Long enough to be seen, never in the way (the page is usable while it lands).
 */
const PAGE_SLIDE = { duration: 480, easing: Easing.bezier(0.32, 0.72, 0, 1) };

/** Wider than this (tablet, desktop browser), a full-width slide is too much travel. */
const WIDE_LAYOUT_MIN_WIDTH = 700;
const WIDE_LAYOUT_TRAVEL = 64;
/** On phones the page that leaves also dims a little, so the arriving one reads as "in front". */
const LEAVING_FADE = 0.45;
/** Progress beyond which a page counts as gone (it is a sliver at the edge by then). */
const GONE_AT = 0.995;
/** A "戻る" only counts for the page change it causes right away. */
const BACK_INTENT_TTL_MS = 600;

const sceneValues = new Map<string, SceneValues>();
let activeTiming = TAB_FADE;
let backIntentAtMs: number | null = null;

function valuesFor(routeName: string): SceneValues {
  let values = sceneValues.get(routeName);
  if (!values) {
    // away = invisible and in place, which is what a plain cross-fade needs
    values = { offset: new Animated.Value(0), fade: new Animated.Value(1) };
    sceneValues.set(routeName, values);
  }
  return values;
}

function depthOf(routeName: string) {
  return ROUTE_DEPTH[routeName] ?? 0;
}

/** Called by "戻る" (button, edge swipe, Android back) right before it navigates. */
export function noteBackNavigation(nowMs = Date.now()) {
  backIntentAtMs = nowMs;
}

function consumeBackIntent(nowMs: number) {
  const fresh = backIntentAtMs !== null && nowMs - backIntentAtMs <= BACK_INTENT_TTL_MS;
  backIntentAtMs = null;
  return fresh;
}

export function resolveSceneTransitionKind(fromRoute: string, toRoute: string, isBack: boolean): SceneTransitionKind {
  const fromDepth = depthOf(fromRoute);
  const toDepth = depthOf(toRoute);
  if (fromDepth === 0 && toDepth === 0) {
    return "tab";
  }
  if (isBack || toDepth < fromDepth) {
    return "pop";
  }
  return "push";
}

type PrepareInput = {
  fromRoute: string;
  toRoute: string;
  width: number;
  reduceMotion: boolean;
  nowMs?: number;
};

/**
 * Set up the next page change. Must run after the navigator knows the new page but before it
 * starts animating (a layout effect of the tab bar does exactly that).
 */
export function prepareSceneTransition({
  fromRoute,
  toRoute,
  width,
  reduceMotion,
  nowMs = Date.now(),
}: PrepareInput): SceneTransitionKind {
  const isBack = consumeBackIntent(nowMs);
  const kind = reduceMotion ? "tab" : resolveSceneTransitionKind(fromRoute, toRoute, isBack);
  const from = valuesFor(fromRoute);
  const to = valuesFor(toRoute);

  if (kind === "tab") {
    activeTiming = TAB_FADE;
    for (const values of [from, to]) {
      values.offset.setValue(0);
      values.fade.setValue(1);
    }
    return kind;
  }

  activeTiming = PAGE_SLIDE;
  const direction = kind === "push" ? 1 : -1;
  const wide = width >= WIDE_LAYOUT_MIN_WIDTH;
  const travel = wide ? WIDE_LAYOUT_TRAVEL : Math.max(width, 1);
  // The two pages move side by side, so the result does not depend on which one is drawn on top.
  to.offset.setValue(direction * travel);
  from.offset.setValue(-direction * travel);
  // A short travel leaves the pages overlapping: there they must cross-fade completely.
  to.fade.setValue(wide ? 1 : 0);
  from.fade.setValue(wide ? 1 : LEAVING_FADE);
  return kind;
}

/**
 * Timing for the navigator. It copies `config` at the moment it starts animating, so the
 * getters let one fixed object serve both the quick tab fade and the longer page slide.
 */
const transitionSpec = {
  animation: "timing" as const,
  config: {
    get duration() {
      return activeTiming.duration;
    },
    get easing() {
      return activeTiming.easing;
    },
  },
};

/** Options for one page of the tab navigator. */
export function sceneTransitionOptions(routeName: string) {
  const { offset, fade } = valuesFor(routeName);
  return {
    transitionSpec,
    sceneStyleInterpolator: ({ current }: { current: { progress: Animated.Value } }) => {
      // 0 while shown, 1 when fully away (on either side)
      const away = current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, 0, 1] });
      // A page that has fully left is hidden outright. Native detaches it anyway; the browser
      // keeps it in the document, where a half-faded page could show after the window grows.
      const present = current.progress.interpolate({
        inputRange: [-1, -GONE_AT, GONE_AT, 1],
        outputRange: [0, 1, 1, 0],
      });
      return {
        sceneStyle: {
          opacity: Animated.multiply(present, Animated.subtract(1, Animated.multiply(away, fade))),
          transform: [{ translateX: Animated.multiply(away, offset) }],
        },
      };
    },
  };
}

export function resetSceneTransitionForTest() {
  sceneValues.clear();
  activeTiming = TAB_FADE;
  backIntentAtMs = null;
}

export function getSceneTransitionTimingForTest() {
  return { duration: transitionSpec.config.duration, easing: transitionSpec.config.easing };
}

import {
  consumePreviousRoutePath,
  getCurrentRoutePath,
  isBackNavigationPending,
  markBackNavigationPending,
  parentRoutePath,
  replaceCurrentRoutePath,
} from "./routeHistory";

type BackNavigationPort = {
  /** Show the given path (switches tab / sets params). */
  navigate: (href: string) => void;
};

type GoBackWithFallbackOptions = {
  fallbackHref?: string;
  /** Clock for tests. */
  now?: number;
};

/**
 * "戻る": go to the screen the user came from, using our own record of visited paths.
 * The router's own back() is not used: every screen lives in one tab navigator, where
 * back() only knows tabs (not song pages) and silently does nothing in many cases.
 */
export function goBackWithFallback(port: BackNavigationPort, options: GoBackWithFallbackOptions = {}) {
  const fallbackHref = options.fallbackHref ?? "/home";
  const now = options.now ?? Date.now();

  // A quick second press (or the button and the swipe together) arrives before the first
  // "戻る" has shown its screen; going back again then would skip a screen.
  if (isBackNavigationPending(now)) {
    return;
  }

  const previousPath = consumePreviousRoutePath();
  if (previousPath) {
    markBackNavigationPending(previousPath, now);
    port.navigate(previousPath);
    return;
  }

  // Opened directly (link, reload): go up to the natural parent screen.
  const current = getCurrentRoutePath();
  const target = (current && parentRoutePath(current)) ?? fallbackHref;
  // forget the page we are leaving so the next "戻る" does not come back to it
  replaceCurrentRoutePath(target);
  markBackNavigationPending(target, now);
  port.navigate(target);
}

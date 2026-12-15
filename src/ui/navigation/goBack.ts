import * as ExpoRouter from "expo-router";

import { goBackWithFallback } from "./backNavigation";

/**
 * Go back to the screen the user came from (or the page's parent, or /home).
 * Reads the router lazily so screens still render in unit tests that mock expo-router.
 */
export function goBack() {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  if (!router) {
    return;
  }
  goBackWithFallback({
    navigate: (href) => router.navigate(href as never),
  });
}

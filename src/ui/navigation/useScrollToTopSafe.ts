import * as ExpoRouter from "expo-router";
import { RefObject, useContext } from "react";

import { InTabsContext } from "./useIsFocusedSafe";

type Scrollable = Parameters<typeof ExpoRouter.useScrollToTop>[0];
const noop = () => undefined;
const useScrollToTopFromRouter: (ref: Scrollable) => void =
  (ExpoRouter as { useScrollToTop?: (ref: Scrollable) => void }).useScrollToTop ?? noop;

/**
 * Pressing the tab of the page already on view scrolls that page back to the top
 * (as in most phone apps). Outside the tab layout (tests that render a screen on its own)
 * the router's hook would throw, so there it does nothing.
 */
export function useScrollToTopSafe(ref: RefObject<unknown>) {
  const inTabs = useContext(InTabsContext);
  if (inTabs) {
    // `inTabs` never changes for a mounted screen, so the hooks called stay the same
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useScrollToTopFromRouter(ref as Scrollable);
  }
}

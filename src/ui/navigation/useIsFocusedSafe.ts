import * as ExpoRouter from "expo-router";
import { createContext, useContext } from "react";

/** Set by the tab layout: screens below it are inside the router's route tree. */
export const InTabsContext = createContext(false);

const alwaysFocused = () => true;
const useIsFocusedFromRouter: () => boolean =
  (ExpoRouter as { useIsFocused?: () => boolean }).useIsFocused ?? alwaysFocused;

/**
 * Whether this screen is the one on view. Tabs stay mounted when hidden, so a screen can use
 * this to stop redrawing while hidden. Outside the tab layout (tests that render a screen on
 * its own) the router's hook would throw, so there it is "always on view".
 */
export function useIsFocusedSafe(): boolean {
  const inTabs = useContext(InTabsContext);
  // `inTabs` never changes for a mounted screen, so the hooks called stay the same
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return inTabs ? useIsFocusedFromRouter() : true;
}

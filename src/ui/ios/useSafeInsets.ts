import { useContext } from "react";
import { EdgeInsets, SafeAreaInsetsContext } from "react-native-safe-area-context";

const ZERO: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Safe-area insets that fall back to zero when no provider is mounted (unit tests). */
export function useSafeInsets(): EdgeInsets {
  return useContext(SafeAreaInsetsContext) ?? ZERO;
}

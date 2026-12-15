import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** True when the user asked the OS (or browser) to reduce motion. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => {
        if (mounted && value) {
          setReduce(true);
        }
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", (value: boolean) => setReduce(Boolean(value)));
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

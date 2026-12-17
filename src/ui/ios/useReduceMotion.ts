import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether the user asked the OS (or browser) to reduce motion.
 * One reading is shared by the whole app, so a list of a hundred buttons does not ask a hundred times.
 */
let reduceMotion = false;
let watching = false;
const listeners = new Set<() => void>();

function update(value: boolean) {
  const next = Boolean(value);
  if (next === reduceMotion) {
    return;
  }
  reduceMotion = next;
  listeners.forEach((listener) => listener());
}

function startWatching() {
  if (watching) {
    return;
  }
  watching = true;
  try {
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then((value) => update(Boolean(value)))
      .catch(() => {});
    AccessibilityInfo.addEventListener?.("reduceMotionChanged", update);
  } catch {
    // no accessibility settings to read: keep motion on
  }
}

function subscribe(listener: () => void) {
  startWatching();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => reduceMotion;
const readOnServer = () => false;

/** True when the user asked the OS (or browser) to reduce motion. */
export function useReduceMotion() {
  return useSyncExternalStore(subscribe, read, readOnServer);
}

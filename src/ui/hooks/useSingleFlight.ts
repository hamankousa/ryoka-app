import { useCallback, useRef, useState } from "react";

/**
 * Runs one task at a time: a second tap while the first is still saving is ignored.
 * Stops a quick double tap on 作成 / 取り込む / 追加 from doing the work twice.
 * `busy` is for greying out the button; the ref is what actually guards, since
 * two taps can land before React re-renders.
 */
export function useSingleFlight() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (task: () => Promise<void>) => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, run };
}

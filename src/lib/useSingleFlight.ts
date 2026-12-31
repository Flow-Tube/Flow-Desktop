import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Runs one action at a time: a call while another is under way, such as a double tap on Create, does
 * nothing. The next call is let through only once the finished action is on screen, so a tap can't
 * land between the end of the action and its dialog closing. Resolves to whether the action ran.
 */
export function useSingleFlight(): [boolean, (action: () => unknown) => Promise<boolean>] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(0);

  useEffect(() => {
    running.current = false;
  }, [finished]);

  const run = useCallback(async (action: () => unknown) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await action();
      return true;
    } finally {
      setBusy(false);
      setFinished((count) => count + 1);
    }
  }, []);

  return [busy, run];
}

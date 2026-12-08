import { useCallback, useEffect, useRef, useState } from "react";

/** A reading shown for a moment after a change; a new id per change replays the pill's fade. */
export function useBriefFeedback<T extends object>(visibleMs: number) {
  const [feedback, setFeedback] = useState<(T & { id: number }) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  useEffect(() => stopTimer, [stopTimer]);

  const show = useCallback(
    (value: T) => {
      setFeedback((previous) => ({ ...value, id: (previous?.id ?? 0) + 1 }));
      stopTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setFeedback(null);
      }, visibleMs);
    },
    [stopTimer, visibleMs],
  );

  const clear = useCallback(() => {
    stopTimer();
    setFeedback(null);
  }, [stopTimer]);

  return { feedback, show, clear };
}

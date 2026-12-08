import { useCallback } from "react";
import { useBriefFeedback } from "./useBriefFeedback";

export type SpeedFeedback = {
  /** New on every change, so the pill's fade replays per key press. */
  id: number;
  rate: number;
};

const SPEED_FEEDBACK_MS = 1200;

/** The short-lived speed reading shown after a key changes the speed. */
export function useSpeedFeedback() {
  const { feedback, show: showReading, clear } = useBriefFeedback<Omit<SpeedFeedback, "id">>(SPEED_FEEDBACK_MS);
  const show = useCallback((rate: number) => showReading({ rate }), [showReading]);
  return { feedback, show, clear };
}

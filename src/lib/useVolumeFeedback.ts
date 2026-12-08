import { useCallback } from "react";
import { useBriefFeedback } from "./useBriefFeedback";

export type VolumeFeedback = {
  /** New on every change, so the pill's fade replays per wheel step. */
  id: number;
  volume: number;
  muted: boolean;
};

const VOLUME_FEEDBACK_MS = 1200;

/** The short-lived volume reading shown after a wheel or key change. */
export function useVolumeFeedback() {
  const { feedback, show: showReading, clear } = useBriefFeedback<Omit<VolumeFeedback, "id">>(VOLUME_FEEDBACK_MS);
  const show = useCallback((volume: number, muted: boolean) => showReading({ volume, muted }), [showReading]);
  return { feedback, show, clear };
}

import { useMemo } from "react";
import { usePlayerStore } from "../store/usePlayerStore";
import { nextOnSkip } from "./autoAdvance";
import type { VideoSummary } from "../types/video";

/** The video the player's Next button would open, for previewing it on hover. */
export function useNextOnSkip(): VideoSummary | null {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const autoplayCandidates = usePlayerStore((s) => s.autoplayCandidates);

  return useMemo(
    () => nextOnSkip({ queue, currentIndex, repeatMode, autoplayCandidates }),
    [queue, currentIndex, repeatMode, autoplayCandidates],
  );
}

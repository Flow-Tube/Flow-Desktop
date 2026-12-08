import { useMemo } from "react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { SETTINGS } from "./settings/schema";
import { upcomingAutoplaySuggestion } from "./autoAdvance";
import type { VideoSummary } from "../types/video";

/** The related video autoplay will start after this one, for previews in the player and the side column. */
export function useUpcomingAutoplay(): VideoSummary | null {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const autoplayCandidates = usePlayerStore((s) => s.autoplayCandidates);
  const autoplay = useAppSettingsStore((s) => s.values[SETTINGS.AUTOPLAY_ENABLED] !== "false");
  const queueAutoplay = useAppSettingsStore((s) => s.values[SETTINGS.QUEUE_AUTOPLAY_ENABLED] !== "false");

  return useMemo(
    () =>
      upcomingAutoplaySuggestion({ queue, currentIndex, repeatMode, autoplayCandidates }, { autoplay, queueAutoplay }),
    [queue, currentIndex, repeatMode, autoplayCandidates, autoplay, queueAutoplay],
  );
}

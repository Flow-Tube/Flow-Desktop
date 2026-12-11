import type { RepeatMode } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";

interface QueueState {
  queue: VideoSummary[];
  currentIndex: number;
  repeatMode: RepeatMode;
  autoplayCandidates: VideoSummary[];
}

interface AutoAdvanceSettings {
  autoplay: boolean;
  queueAutoplay: boolean;
}

function queuedNext({ queue, currentIndex, repeatMode }: QueueState): VideoSummary | null {
  return queue[currentIndex + 1] ?? (repeatMode === "all" ? queue[0] : undefined) ?? null;
}

function firstUnqueuedCandidate({ queue, autoplayCandidates }: QueueState): VideoSummary | null {
  const queuedIds = new Set(queue.map((item) => item.id));
  return autoplayCandidates.find((item) => !queuedIds.has(item.id)) ?? null;
}

/**
 * What plays by itself when a video ends, in Flow for Android's order: while the queue has more,
 * only the queue switch counts and a suggestion never jumps ahead of it. Past the end of the queue,
 * only the related videos switch counts.
 */
export function nextAutoAdvanceVideo(state: QueueState, settings: AutoAdvanceSettings): VideoSummary | null {
  if (state.queue.length === 0) return null;
  const queued = queuedNext(state);
  if (queued) return settings.queueAutoplay ? queued : null;
  return settings.autoplay ? firstUnqueuedCandidate(state) : null;
}

/** What the Next button plays: the queue first, then a suggestion, whatever the autoplay switches say. */
export function nextOnSkip(state: QueueState): VideoSummary | null {
  if (state.queue.length === 0) return null;
  return queuedNext(state) ?? firstUnqueuedCandidate(state);
}

/**
 * The suggestion autoplay will start when this video ends, or null when nothing will, the queue
 * plays next, or the video loops. Previews show only this, never a queued item.
 */
export function upcomingAutoplaySuggestion(state: QueueState, settings: AutoAdvanceSettings): VideoSummary | null {
  if (state.repeatMode === "one") return null;
  const next = nextAutoAdvanceVideo(state, settings);
  if (!next || state.queue.some((item) => item.id === next.id)) return null;
  return next;
}

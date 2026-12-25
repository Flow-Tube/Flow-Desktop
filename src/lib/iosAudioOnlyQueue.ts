import type { VideoSummary } from "../types/video";
import type { QueueAddResult } from "../store/usePlayerStore";
import { isYoutubeVideoId } from "./thumbnails";

/** What is only listened to has a queue of its own, which takes videos in place of the player's. */
export interface AudioOnlyQueue {
  has: (videoId: string) => boolean;
  /** `next` puts it right after the one playing, even if it is already queued. */
  add: (video: VideoSummary, next: boolean) => QueueAddResult;
  remove: (videoId: string) => void;
}

let current: () => AudioOnlyQueue | null = () => null;

/** The store registers here, because the player's store, which asks, is one it imports itself. */
export function provideAudioOnlyQueue(queue: () => AudioOnlyQueue | null): void {
  current = queue;
}

/** The queue a video belongs in while a video is only listened to; null when the player's own takes it. */
export function audioOnlyQueueFor(videoId: string): AudioOnlyQueue | null {
  return isYoutubeVideoId(videoId) ? current() : null;
}

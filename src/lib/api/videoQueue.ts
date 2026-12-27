import { invokeBackend } from "./errors";

/** The JSON of the queue `videoId` was last played from, or null when it was last played alone. */
export function loadVideoQueueState(videoId: string): Promise<string | null> {
  return invokeBackend<string | null>("load_video_queue_state", { videoId });
}

/** Saves the queue `key`, which `videoId` is playing from. */
export function saveVideoQueueState(key: string, videoId: string, state: string): Promise<void> {
  return invokeBackend<void>("save_video_queue_state", { key, videoId, state });
}

/** Notes that `videoId` was played on its own. */
export function clearVideoQueueState(videoId: string): Promise<void> {
  return invokeBackend<void>("clear_video_queue_state", { videoId });
}

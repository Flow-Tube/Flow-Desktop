import { invokeBackend } from "./errors";

/** The saved video queue's JSON, or null when nothing is saved. */
export function loadVideoQueueState(): Promise<string | null> {
  return invokeBackend<string | null>("load_video_queue_state");
}

export function saveVideoQueueState(state: string): Promise<void> {
  return invokeBackend<void>("save_video_queue_state", { state });
}

export function clearVideoQueueState(): Promise<void> {
  return invokeBackend<void>("clear_video_queue_state");
}

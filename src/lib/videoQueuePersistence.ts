import type { PlayerState, PlaylistContext } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";

export type VideoQueueSnapshot = Pick<
  PlayerState,
  "queue" | "currentIndex" | "playlistContext" | "unshuffledQueue" | "manualQueueIds"
>;

/** A video queue as it is saved between launches. */
interface SavedVideoQueue {
  version: 1;
  queue: VideoSummary[];
  playlistContext: PlaylistContext | null;
  /** The ids in the order turning shuffle off restores; null while shuffle is off. */
  unshuffledIds: string[] | null;
  manualQueueIds: string[];
  /** The playlist's later pages had not all joined the queue. */
  missingLaterPages: boolean;
}

export interface RestoredVideoQueue extends VideoQueueSnapshot {
  missingLaterPages: boolean;
}

const MAX_SAVED_VIDEOS = 500;
const SAVED_BEFORE_CURRENT = 50;

/** Names the queue between saves: its playlist, or its first video for one put together by hand. */
export function videoQueueKey({ queue, playlistContext, unshuffledQueue }: VideoQueueSnapshot): string {
  return playlistContext ? `list:${playlistContext.id}` : `video:${(unshuffledQueue ?? queue)[0]?.id ?? ""}`;
}

/** The queue as JSON, a long one cut to the videos around the one playing; null when there is no queue worth saving. */
export function serializeVideoQueue(snapshot: VideoQueueSnapshot, missingLaterPages: boolean): string | null {
  const { queue, currentIndex, playlistContext, unshuffledQueue, manualQueueIds } = snapshot;
  const current = queue[currentIndex];
  if (queue.length < 2 || !current) return null;
  const start = Math.max(0, Math.min(currentIndex - SAVED_BEFORE_CURRENT, queue.length - MAX_SAVED_VIDEOS));
  const kept = queue.slice(start, start + MAX_SAVED_VIDEOS);
  const keptIds = new Set(kept.map((video) => video.id));
  const saved: SavedVideoQueue = {
    version: 1,
    queue: kept,
    playlistContext,
    unshuffledIds: unshuffledQueue?.map((video) => video.id).filter((id) => keptIds.has(id)) ?? null,
    manualQueueIds: [...manualQueueIds].filter((id) => keptIds.has(id)),
    // Reading the pages again would put back the videos a cut left out, in the wrong place.
    missingLaterPages: missingLaterPages && kept.length === queue.length,
  };
  return JSON.stringify(saved);
}

const isVideo = (value: unknown): value is VideoSummary =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as VideoSummary).id === "string" &&
  typeof (value as VideoSummary).title === "string" &&
  typeof (value as VideoSummary).channelName === "string";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

function readContext(value: unknown): PlaylistContext | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, title, editable, reorderable } = value as Partial<PlaylistContext>;
  if (typeof id !== "string" || typeof title !== "string") return null;
  return { id, title, editable: editable === true, reorderable: reorderable === true };
}

/** Reads saved JSON back, set to play `videoId`; null when the queue no longer holds it. */
export function parseVideoQueue(json: string | null, videoId: string): RestoredVideoQueue | null {
  if (!json) return null;
  let saved: Partial<SavedVideoQueue> | null;
  try {
    saved = JSON.parse(json) as Partial<SavedVideoQueue> | null;
  } catch {
    return null;
  }
  if (saved?.version !== 1 || !Array.isArray(saved.queue)) return null;
  const queue = saved.queue.filter(isVideo);
  const currentIndex = queue.findIndex((video) => video.id === videoId);
  if (currentIndex < 0) return null;

  const byId = new Map(queue.map((video) => [video.id, video]));
  const unshuffled = Array.isArray(saved.unshuffledIds)
    ? strings(saved.unshuffledIds).flatMap((id) => byId.get(id) ?? [])
    : null;
  return {
    queue,
    currentIndex,
    playlistContext: readContext(saved.playlistContext),
    unshuffledQueue: unshuffled,
    manualQueueIds: new Set(strings(saved.manualQueueIds)),
    missingLaterPages: saved.missingLaterPages === true,
  };
}

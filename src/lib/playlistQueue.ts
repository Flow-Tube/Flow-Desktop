import { usePlayerStore, type PlaylistContext } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";

/**
 * Adds the rest of a playlist to the queue that started with its `loaded` videos. Playback never
 * waits for it, and if the pages can't be read the queue keeps what it has. Videos the viewer took
 * out of the queue meanwhile stay out.
 */
export async function queueLaterPages(
  context: PlaylistContext,
  loaded: readonly VideoSummary[],
  loadAll: () => Promise<VideoSummary[]>,
): Promise<void> {
  let all: VideoSummary[];
  try {
    all = await loadAll();
  } catch (error) {
    console.warn("Failed to queue the rest of the playlist", error);
    return;
  }
  const queued = new Set(loaded.map((video) => video.id));
  usePlayerStore.getState().extendPlaylistQueue(context, all.filter((video) => !queued.has(video.id)));
}

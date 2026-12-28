import { usePlayerStore } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";
import { loadVideoQueueState } from "./api/videoQueue";
import { firstPlaylistPage, loadRemainingPlaylistVideos } from "./playlistPages";
import { queueLaterPages } from "./playlistQueue";
import { parseVideoQueue } from "./videoQueuePersistence";

/**
 * Plays the video Continue watching offers inside the queue it was left in, or alone when it had
 * none. False when something else started playing first.
 */
export async function playContinueWatching(video: VideoSummary): Promise<boolean> {
  const saved = parseVideoQueue(await loadVideoQueueState().catch(() => null), video.id);
  const player = usePlayerStore.getState();
  if (player.currentVideo) return false;
  if (!saved) {
    player.setQueue([video], 0);
    return true;
  }
  player.restoreQueue(saved);
  const { playlistContext: context, queue, missingLaterPages } = saved;
  if (context && missingLaterPages) {
    void queueLaterPages(context, queue, async () => {
      const first = await firstPlaylistPage(context.id, video.id);
      return loadRemainingPlaylistVideos(context.id, first.videos ?? [], first.nextPageToken);
    });
  }
  return true;
}

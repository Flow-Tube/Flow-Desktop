import { usePlayerStore } from "../store/usePlayerStore";
import { remoteControl } from "../store/useRemoteControlStore";
import { startPlay } from "../store/usePrivatePlayStore";
import type { VideoSummary } from "../types/video";
import { isNonYoutubeId } from "./titleId";
import { routeForVideo } from "./openTarget";

/**
 * Not for Shorts, whose player keeps going, nor for a file on this computer. While another device
 * is controlled it does the playing and the recording, and wouldn't know to leave this one out.
 */
export function canPlayIncognito(video: VideoSummary): boolean {
  return routeForVideo(video).startsWith("/watch/") && !isNonYoutubeId(video.id) && !video.isUpcoming && !remoteControl();
}

/** Plays `video` on its own, with nothing about it saved. The caller shows its page. */
export function playVideoIncognito(video: VideoSummary): void {
  startPlay("video", true, () => usePlayerStore.getState().setQueue([video], 0));
}

import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";

/**
 * Call just before opening one video picked from a feed, a list or the related column. With
 * Start videos paused on it opens paused, as on Flow for Android; the video already playing is
 * left as it is. Playlists, Next, autoplay and links from outside the app don't call this.
 */
export function armStartPausedFor(videoId: string): void {
  const player = usePlayerStore.getState();
  const wanted = useAppSettingsStore.getState().values[SETTINGS.START_VIDEOS_PAUSED] === "true";
  player.armStartPaused(wanted && player.currentVideo?.id !== videoId ? videoId : null);
}

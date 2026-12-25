import { SETTINGS } from "./settings/schema";
import { startsVideosPaused } from "./startPaused";
import { isYoutubeVideoId } from "./thumbnails";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

let connected = false;
/** The video whose picture was asked for in the car, which must not turn into sound again at once. */
let pictureFor: string | null = null;
const connectionListeners = new Set<(connected: boolean) => void>();

export function setCarPlayConnected(next: boolean): void {
  if (connected && !next) pictureFor = null;
  if (connected === next) return;
  connected = next;
  for (const listener of connectionListeners) listener(connected);
}

export function isCarPlayConnected(): boolean {
  return connected;
}

export function onCarPlayConnectedChange(listener: (connected: boolean) => void): () => void {
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

export function keepPictureInCar(videoId: string): void {
  if (pictureFor === videoId) return;
  pictureFor = videoId;
  for (const listener of connectionListeners) listener(connected);
}

/**
 * Whether a video that is opened now is only listened to, because the car plays it. The player opens it
 * paused, so that its stream isn't loaded beside the sound; Play on the video itself shows the picture.
 */
export function opensAsSound(videoId: string): boolean {
  return (
    connected
    && videoId !== pictureFor
    && isYoutubeVideoId(videoId)
    && !startsVideosPaused()
    && useAppSettingsStore.getState().values[SETTINGS.CARPLAY_AUDIO_ONLY] !== "false"
  );
}

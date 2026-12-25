import { SETTINGS } from "./settings/schema";
import { startsVideosPaused } from "./startPaused";
import { isYoutubeVideoId } from "./thumbnails";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

let connected = false;
/** The video whose picture was asked for in the car, which must not turn into sound again at once. */
let pictureFor: string | null = null;

export function setCarPlayConnected(next: boolean): void {
  if (connected && !next) pictureFor = null;
  connected = next;
}

export function isCarPlayConnected(): boolean {
  return connected;
}

export function keepPictureInCar(videoId: string): void {
  pictureFor = videoId;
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

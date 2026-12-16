import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/**
 * Start videos paused: every video the player moves to opens paused, however it was reached (a
 * card, a link, Back and Forward, Next, Previous, autoplay or a tab coming back). Moving the same
 * playback, to the pop-out or another window or from a linked device, keeps its state.
 */
export function startsVideosPaused(): boolean {
  return useAppSettingsStore.getState().values[SETTINGS.START_VIDEOS_PAUSED] === "true";
}

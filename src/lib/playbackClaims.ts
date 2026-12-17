import { CURRENT_WINDOW_LABEL } from "./appWindow";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/**
 * Whether a player that just started in the window `source` pauses the players in this one.
 * With "Play in more than one window" on, they keep playing (#1026). The claim still moves media
 * keys and the tray to the window that started last, so it is sent either way.
 */
export function claimPausesThisWindow(source: string): boolean {
  if (source === CURRENT_WINDOW_LABEL) return false;
  return useAppSettingsStore.getState().values[SETTINGS.PLAY_IN_SEVERAL_WINDOWS] !== "true";
}

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

import { IS_MAIN_WINDOW } from "./appWindow";
import { logToBackend } from "./diagnostics";
import { SETTINGS } from "./settings/schema";
import { APP_TITLEBAR_HEIGHT, IS_MACOS_RUNTIME } from "./platform";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/**
 * Where the minimize, maximize and close buttons go on Linux and Windows (#755). `system` gives the
 * window the system's own title bar and frame instead of Flow's (#931).
 */
export type WindowButtonsPlace = "titlebar" | "topbar" | "none" | "system";

export function readWindowButtonsPlace(raw: string | undefined, isMac = IS_MACOS_RUNTIME): WindowButtonsPlace {
  if (raw === "topbar" || raw === "none") return raw;
  return raw === "system" && !isMac ? "system" : "titlebar";
}

/** Whether Flow draws the window's frame itself: its title bar, drag area and resize edges. */
export const drawsOwnFrame = (place: WindowButtonsPlace): boolean => place !== "system";

/**
 * Whether Flow's own title bar shows. With the buttons in the top bar, a screen that has no top
 * bar (onboarding, the startup screen, the full music player) keeps the title bar, so the window
 * can still be moved and closed. macOS draws its own.
 */
export function showsTitleBar(place: WindowButtonsPlace, screenHasTopBar: boolean, isMac = IS_MACOS_RUNTIME): boolean {
  if (isMac) return false;
  if (place === "titlebar") return true;
  if (place === "none" || place === "system") return false;
  return !screenHasTopBar;
}

export const titleBarHeight = (shown: boolean): number => (shown ? APP_TITLEBAR_HEIGHT : 0);

export function useWindowButtonsPlace(): WindowButtonsPlace {
  return useAppSettingsStore((state) => readWindowButtonsPlace(state.values[SETTINGS.WINDOW_BUTTONS]));
}

/**
 * Hands the choice to the backend once settings are loaded and on every change: it switches the
 * frame of every Flow window and saves the choice for the next launch, when the windows are built
 * with it. The main window speaks for all of them.
 */
export function useWindowButtonsSync(): void {
  const place = useWindowButtonsPlace();
  const loaded = useAppSettingsStore((state) => state.loaded);
  useEffect(() => {
    if (!loaded || !IS_MAIN_WINDOW || IS_MACOS_RUNTIME) return;
    invoke("set_window_buttons", { place }).catch((cause: unknown) => {
      void logToBackend("warn", "window buttons change failed", { place, cause: String(cause) });
    });
  }, [loaded, place]);
}

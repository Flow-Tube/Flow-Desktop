import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

import { IS_MAIN_WINDOW } from "./appWindow";
import { logToBackend } from "./diagnostics";
import { readInterfaceZoom } from "./interfaceZoom";
import { useWindowControls } from "./useWindowControls";
import { SETTINGS } from "./settings/schema";
import { APP_TITLEBAR_HEIGHT, IS_MACOS_RUNTIME } from "./platform";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/**
 * Where the minimize, maximize and close buttons go on Linux and Windows (#755). `system` gives the
 * window the system's own title bar and frame instead of Flow's (#931). macOS offers the title bar
 * (its own, as always) or the top bar, where the traffic lights sit over Flow's top bar.
 */
export type WindowButtonsPlace = "titlebar" | "topbar" | "none" | "system";

export function readWindowButtonsPlace(raw: string | undefined, isMac = IS_MACOS_RUNTIME): WindowButtonsPlace {
  if (raw === "topbar") return raw;
  if (isMac) return "titlebar";
  if (raw === "none" || raw === "system") return raw;
  return "titlebar";
}

/**
 * The strip a macOS screen without a top bar keeps for the traffic lights to sit in and the window
 * to be dragged by. They are centred in the 56-point top bar, so they reach 35 points down.
 */
export const MAC_BUTTON_STRIP_HEIGHT = 40;

/** Room the three traffic lights take at the start of the top bar, in points: 18 in, 54 wide, 12 after. */
export const MAC_TRAFFIC_LIGHTS_ROOM = 84;

/** Whether Flow draws the window's frame itself: its title bar, drag area and resize edges. */
export const drawsOwnFrame = (place: WindowButtonsPlace): boolean => place !== "system";

/**
 * Whether Flow's own title bar shows. With the buttons in the top bar, a screen that has no top
 * bar (onboarding, the startup screen, the full music player) keeps the title bar, so the window
 * can still be moved and closed. macOS draws its own.
 */
export function showsTitleBar(place: WindowButtonsPlace, screenHasTopBar: boolean, isMac = IS_MACOS_RUNTIME): boolean {
  if (isMac) return place === "topbar" && !screenHasTopBar;
  if (place === "titlebar") return true;
  if (place === "none" || place === "system") return false;
  return !screenHasTopBar;
}

export const titleBarHeight = (shown: boolean, isMac = IS_MACOS_RUNTIME): number =>
  shown ? (isMac ? MAC_BUTTON_STRIP_HEIGHT : APP_TITLEBAR_HEIGHT) : 0;

let launchedPlace: Promise<WindowButtonsPlace> | null = null;

/**
 * macOS: whether this window was built with the traffic lights over the top bar. A change in
 * Settings applies when Flow restarts, so the page follows the launch, not the setting.
 */
export function useMacButtonsInTopBar(isMac = IS_MACOS_RUNTIME): boolean {
  const [inTopBar, setInTopBar] = useState(false);
  useEffect(() => {
    if (!isMac) return;
    let live = true;
    launchedPlace ??= invoke<string>("window_buttons_at_launch")
      .then((place) => readWindowButtonsPlace(place, true))
      .catch(() => "titlebar" as const);
    void launchedPlace.then((place) => {
      if (live) setInTopBar(place === "topbar");
    });
    return () => {
      live = false;
    };
  }, [isMac]);
  return inTopBar;
}

/**
 * Room, in CSS pixels, a row at the top left of the window leaves for the traffic lights over it:
 * 0 unless they sit over the top bar and the window is not fullscreen, where macOS hides them.
 * They keep their size in points whatever the interface size, and stay at the physical left in
 * right-to-left layouts, so callers give it as `paddingLeft`.
 */
export function useMacTrafficLightsRoom(): number {
  const inTopBar = useMacButtonsInTopBar();
  const { isFullscreen } = useWindowControls();
  const zoom = useAppSettingsStore((state) => readInterfaceZoom(state.values[SETTINGS.INTERFACE_ZOOM]));
  return inTopBar && !isFullscreen ? MAC_TRAFFIC_LIGHTS_ROOM / zoom : 0;
}

/** The place the page lays itself out for: on macOS the one this launch was built with. */
export function useLaidOutWindowButtonsPlace(): WindowButtonsPlace {
  const place = useWindowButtonsPlace();
  const macInTopBar = useMacButtonsInTopBar();
  if (!IS_MACOS_RUNTIME) return place;
  return macInTopBar ? "topbar" : "titlebar";
}

export function useWindowButtonsPlace(): WindowButtonsPlace {
  return useAppSettingsStore((state) => readWindowButtonsPlace(state.values[SETTINGS.WINDOW_BUTTONS]));
}

/**
 * Hands the choice to the backend once settings are loaded and on every change: it switches the
 * frame of every Flow window (not on macOS, which waits for a restart) and saves the choice for the
 * next launch, when the windows are built with it. The main window speaks for all of them.
 */
export function useWindowButtonsSync(): void {
  const place = useWindowButtonsPlace();
  const loaded = useAppSettingsStore((state) => state.loaded);
  useEffect(() => {
    if (!loaded || !IS_MAIN_WINDOW) return;
    invoke("set_window_buttons", { place }).catch((cause: unknown) => {
      void logToBackend("warn", "window buttons change failed", { place, cause: String(cause) });
    });
  }, [loaded, place]);
}

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";

const ON_IOS = (() => {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
})();

const setImmersive = (on: boolean) => {
  if (!ON_IOS) return;
  invoke("set_immersive", { on }).catch(() => {
    // Only iOS builds carry this command, and the bar simply stays visible without it.
  });
};

export type PreferredOrientation = "landscape" | "portrait" | "all";

/**
 * Asks iOS 16+ to rotate the window to landscape (entering fullscreen on a phone) or portrait
 * (leaving fullscreen), without locking out subsequent physical rotations. A no-op off iOS.
 */
export function requestOrientation(orientation: PreferredOrientation) {
  if (!ON_IOS) return;
  invoke("set_preferred_orientation", { orientation }).catch(() => {
    // Only iOS builds carry this command.
  });
}

/**
 * Asks iPadOS/iOS to hide the status bar and fade out the home indicator while `on` (fullscreen
 * video). A no-op everywhere but iOS.
 */
export function useImmersiveChrome(on: boolean) {
  useEffect(() => {
    setImmersive(on);
  }, [on]);

  // Leaving the player for good must not leave the bar hidden.
  useEffect(() => () => setImmersive(false), []);
}

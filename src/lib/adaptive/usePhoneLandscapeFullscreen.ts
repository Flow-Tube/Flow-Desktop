import { useEffect, useRef } from "react";
import { platform } from "@tauri-apps/plugin-os";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useWindowSize } from "./useWindowSizeClass";
import { WIDTH_BREAKPOINT } from "./windowSizeClass";

const ON_MOBILE = (() => {
  try {
    const os = platform();
    return os === "ios" || os === "android";
  } catch {
    return false;
  }
})();

/**
 * Automatically toggles video fullscreen when a phone is physically rotated between portrait and
 * landscape while watching a video (not minimized to mini player).
 *
 * Tablets (shortest side >= 600 px) are unaffected so iPad landscape keeps its split watch layout.
 * Reacts only to orientation transitions so explicitly exiting fullscreen while staying in landscape
 * does not immediately bounce back into fullscreen.
 */
export function usePhoneLandscapeFullscreen() {
  const { width, height } = useWindowSize();
  const hasVideo = usePlayerStore((s) => s.currentVideo !== null);
  const videoPlayerMode = usePlayerStore((s) => s.videoPlayerMode);
  const isPhone = ON_MOBILE && Math.min(width, height) < WIDTH_BREAKPOINT.medium;
  const isLandscape = width > height;
  const prevLandscapeRef = useRef<boolean | null>(null);

  useEffect(() => {
    const prev = prevLandscapeRef.current;
    prevLandscapeRef.current = isLandscape;
    if (!isPhone || !hasVideo || videoPlayerMode !== "watch" || prev === null || prev === isLandscape) {
      return;
    }
    const store = usePlayerStore.getState();
    if (isLandscape && !store.isVideoFullscreen) {
      store.setIsVideoFullscreen(true);
    } else if (!isLandscape && store.isVideoFullscreen) {
      store.setIsVideoFullscreen(false);
    }
  }, [isPhone, isLandscape, hasVideo, videoPlayerMode]);
}

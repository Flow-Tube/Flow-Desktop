import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

import { usePlayerStore, videoFillsScreen } from "../store/usePlayerStore";
import { useWindowFullscreenStore } from "../store/useWindowFullscreenStore";
import { logToBackend } from "./diagnostics";

type SetNativeFullscreen = (fullscreen: boolean) => Promise<void>;

/** The player's command: it also keeps a maximized Windows window maximized on the way out. */
const setNativeFullscreen: SetNativeFullscreen = (fullscreen) => invoke("set_player_fullscreen", { fullscreen });

let pending = 0;

/** The fullscreen the player should hold the window in: its own, or the one the user chose. */
export function playerWindowFullscreen(videoFullscreen: boolean): boolean {
  return videoFullscreen || useWindowFullscreenStore.getState().appFullscreen;
}

/** F11: the whole window in and out of fullscreen. Leaving it while a video is fullscreen takes the video out too. */
export async function toggleWindowFullscreen(apply: SetNativeFullscreen = setNativeFullscreen): Promise<void> {
  const next = !useWindowFullscreenStore.getState().appFullscreen;
  useWindowFullscreenStore.getState().setAppFullscreen(next);
  const player = usePlayerStore.getState();
  if (!next && videoFillsScreen(player)) player.setIsVideoFullscreen(false);
  pending += 1;
  try {
    await apply(next);
  } catch (cause) {
    useWindowFullscreenStore.getState().setAppFullscreen(!next);
    void logToBackend("warn", "window fullscreen key failed", { fullscreen: next, cause: String(cause) });
  } finally {
    pending -= 1;
  }
}

/**
 * A window that leaves fullscreen some other way (the window manager, the macOS green button)
 * is no longer fullscreen by the user's choice. Reports during an F11 change are ignored.
 */
export function noteWindowFullscreen(fullscreen: boolean): void {
  if (pending > 0 || fullscreen) return;
  if (useWindowFullscreenStore.getState().appFullscreen) useWindowFullscreenStore.getState().setAppFullscreen(false);
}

export function useWindowFullscreenTracking(): void {
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const appWindow = getCurrentWindow();
      const dispose = await appWindow.onResized(() => {
        if (pending > 0) return;
        void appWindow.isFullscreen().then(noteWindowFullscreen, () => {});
      });
      if (disposed) dispose();
      else unlisten = dispose;
    })().catch(() => {
      // Not running under Tauri (tests): nothing to follow.
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}

import { listen } from "@tauri-apps/api/event";

import { invokeBackend } from "../api/errors";
import { IS_MACOS_RUNTIME } from "../platform";

/** Phase changes of a trackpad scroll, from src-tauri/src/macos_trackpad.rs. */
export interface TrackpadPhase {
  phase: "began" | "ended" | "momentum";
  naturalScrolling: boolean;
}

/** Whether this platform reports when the fingers touch and lift. */
export const HAS_TRACKPAD_PHASES = IS_MACOS_RUNTIME;

/** Calls `onPhase` for every trackpad phase change until the returned function runs. */
export function listenTrackpadPhases(onPhase: (event: TrackpadPhase) => void): () => void {
  if (!HAS_TRACKPAD_PHASES) return () => {};
  let stopped = false;
  let unlisten: (() => void) | undefined;
  listen<TrackpadPhase>("trackpad-phase", (event) => onPhase(event.payload))
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    })
    .catch(() => {});
  return () => {
    stopped = true;
    unlisten?.();
  };
}

/** A tap on Force Touch trackpads. Best effort: a missed tap changes nothing. */
export function hapticTick(): void {
  if (!HAS_TRACKPAD_PHASES) return;
  invokeBackend<void>("haptic_tick").catch(() => {});
}

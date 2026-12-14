import { useEffect, useRef } from "react";

import { SETTINGS } from "../settings/schema";
import { controlsHideDelayMs } from "../playerChrome";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";

/**
 * The chosen controls hide delay, as a ref read when the timer starts. A value would have to be a
 * dependency of the reveal callbacks, and those must keep one identity (see playerChrome.ts).
 */
export function useControlsHideDelayRef() {
  const delayMs = controlsHideDelayMs(useAppSettingsStore((state) => state.values[SETTINGS.PLAYER_CONTROLS_HIDE_DELAY]));
  const ref = useRef(delayMs);
  useEffect(() => {
    ref.current = delayMs;
  }, [delayMs]);
  return ref;
}

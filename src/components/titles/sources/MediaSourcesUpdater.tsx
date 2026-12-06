import { useEffect } from "react";

import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { useMediaSourcesStore } from "../../../store/useMediaSourcesStore";

/** The backend checks a list at most every 12 hours; asking hourly catches a long-open app. */
const ASK_EVERY_MS = 60 * 60 * 1000;

/** Checks source lists for updates at start-up and while the app stays open, only while Movies & TV is on. */
export function MediaSourcesUpdater() {
  const enabled = useTitlesEnabled();
  useEffect(() => {
    if (!enabled) return;
    const check = () => void useMediaSourcesStore.getState().update(false);
    check();
    const timer = window.setInterval(check, ASK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return null;
}

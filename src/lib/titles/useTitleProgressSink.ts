import { useEffect, type RefObject } from "react";

import { saveTitleProgress } from "../api/titles";
import type { PlaybackPosition } from "./playbackPosition";

const SAVE_EVERY_MS = 10_000;

/**
 * Saves the Movies & TV player's position to the title's own progress, never to watch history.
 * It saves only once playback reached its start position, so a stream that failed or restarted
 * before then can't overwrite where the viewer was. `onClosed` runs after the last save.
 */
export function useTitleProgressSink(
  video: HTMLVideoElement | null,
  mediaId: string,
  position: RefObject<PlaybackPosition>,
  onClosed: () => void,
) {
  useEffect(() => {
    if (!video) return;
    let lastSaved = -1;
    const save = (): Promise<unknown> | null => {
      const { sec, durationSec, reached } = position.current;
      if (!reached || durationSec <= 0) return null;
      const at = Math.min(sec, durationSec);
      if (Math.abs(at - lastSaved) < 1) return null;
      lastSaved = at;
      return saveTitleProgress(mediaId, Math.round(at * 1000), Math.round(durationSec * 1000)).catch(() => undefined);
    };
    const timer = window.setInterval(() => {
      if (!video.paused) void save();
    }, SAVE_EVERY_MS);
    const saveNow = () => void save();
    video.addEventListener("pause", saveNow);
    video.addEventListener("ended", saveNow);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("pause", saveNow);
      video.removeEventListener("ended", saveNow);
      // The engine may have detached already; the position kept its last values.
      void (save() ?? Promise.resolve()).then(onClosed);
    };
  }, [video, mediaId, position, onClosed]);
}

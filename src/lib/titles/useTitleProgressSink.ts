import { useEffect } from "react";

import { saveTitleProgress } from "../api/titles";

const SAVE_EVERY_MS = 10_000;

/** Saves the Movies & TV player's position to the title's own progress, never to watch history. */
export function useTitleProgressSink(video: HTMLVideoElement | null, mediaId: string) {
  useEffect(() => {
    if (!video) return;
    let lastSaved = -1;
    const save = () => {
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const position = Math.min(video.currentTime, duration);
      if (Math.abs(position - lastSaved) < 1) return;
      lastSaved = position;
      void saveTitleProgress(mediaId, Math.round(position * 1000), Math.round(duration * 1000)).catch(() => undefined);
    };
    const timer = window.setInterval(() => {
      if (!video.paused) save();
    }, SAVE_EVERY_MS);
    video.addEventListener("pause", save);
    video.addEventListener("ended", save);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("pause", save);
      video.removeEventListener("ended", save);
      save();
    };
  }, [video, mediaId]);
}

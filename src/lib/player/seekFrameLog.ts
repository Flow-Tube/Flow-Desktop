import { useEffect, type RefObject } from "react";

import { IS_LINUX_RUNTIME } from "../platform";

/**
 * What a Linux report needs to tell a decoder fault from a buffer fault after a seek (#949): the
 * size the video decodes at, and how many frames the second after each seek decoded, dropped or
 * flagged as corrupted. Logged whether or not the seek frame hold runs.
 */

export interface FrameCounts {
  total: number;
  dropped: number;
  corrupted: number;
}

/** Frames the seek settles over before they are counted. */
export const SEEK_FRAMES_SETTLE_MS = 1000;

export function readFrameCounts(video: HTMLVideoElement): FrameCounts | null {
  if (typeof video.getVideoPlaybackQuality !== "function") return null;
  const quality = video.getVideoPlaybackQuality();
  return {
    total: quality.totalVideoFrames,
    dropped: quality.droppedVideoFrames,
    corrupted: quality.corruptedVideoFrames ?? 0,
  };
}

/** The frames counted between two readings. A media reload resets the counters, so a drop counts from zero. */
export function framesBetween(before: FrameCounts | null, after: FrameCounts | null): FrameCounts | null {
  if (!after) return null;
  if (!before || after.total < before.total) return after;
  return {
    total: after.total - before.total,
    dropped: after.dropped - before.dropped,
    corrupted: after.corrupted - before.corrupted,
  };
}

type PlayerLog = (event: string, payload?: Record<string, unknown>) => void;

/** Logs `video-size` on every decoded size change and `seek-frames` a second after each seek lands. */
export function useSeekFrameLog(
  videoRef: RefObject<HTMLVideoElement | null>,
  logRef: RefObject<PlayerLog>,
  mediaIdentity: unknown,
  enabled = IS_LINUX_RUNTIME,
): void {
  useEffect(() => {
    const video = videoRef.current;
    if (!enabled || !video) return;
    let atSeek: FrameCounts | null = null;
    let target = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const onResize = () => {
      logRef.current("video-size", { width: video.videoWidth, height: video.videoHeight });
    };
    const onSeeking = () => {
      clear();
      atSeek = readFrameCounts(video);
      target = video.currentTime;
    };
    const onSeeked = () => {
      clear();
      timer = setTimeout(() => {
        timer = null;
        const frames = framesBetween(atSeek, readFrameCounts(video));
        if (!frames) return;
        logRef.current("seek-frames", {
          to: target,
          decoded: frames.total,
          dropped: frames.dropped,
          corrupted: frames.corrupted,
          width: video.videoWidth,
          height: video.videoHeight,
        });
      }, SEEK_FRAMES_SETTLE_MS);
    };
    video.addEventListener("resize", onResize);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    return () => {
      clear();
      video.removeEventListener("resize", onResize);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
    };
  }, [enabled, logRef, mediaIdentity, videoRef]);
}

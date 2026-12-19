import { useEffect, useRef, type RefObject } from "react";

import { StallWatch } from "../sabrQuality";

const POLL_MS = 500;

/** Calls `onStepDown` when the source named by `sourceKey` has stalled long enough to need a lower quality. */
export function useStallStepDown({
  videoRef,
  sourceKey,
  isPlaying,
  onStepDown,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Null for a source that steps down by itself. */
  sourceKey: string | null;
  isPlaying: boolean;
  onStepDown: () => void;
}) {
  const latest = useRef({ isPlaying, onStepDown });
  useEffect(() => {
    latest.current = { isPlaying, onStepDown };
  }, [isPlaying, onStepDown]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !sourceKey) return;
    const watch = new StallWatch(Date.now());
    const onSeeking = () => watch.seeked(Date.now());
    video.addEventListener("seeking", onSeeking);
    const timer = window.setInterval(() => {
      const ready = video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
      const idle = !latest.current.isPlaying || video.ended;
      if (watch.check(idle ? "idle" : ready ? "playing" : "stalled", Date.now())) latest.current.onStepDown();
    }, POLL_MS);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("seeking", onSeeking);
    };
  }, [sourceKey, videoRef]);
}

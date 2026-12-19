import { useCallback, useRef } from "react";

import { usePlayerStore } from "../store/usePlayerStore";
import { newWheelGesture, wheelStep } from "./wheelVolume";

interface UseWheelSeekOptions {
  enabled: boolean;
  /** Seconds per wheel step: the seek interval. */
  step: number;
  duration: number;
  seekTo: (time: number) => void;
  /** Another player's time; the YouTube player's comes from its store. */
  currentTime?: () => number;
}

/** Ignore wheel-seek briefly after page/container scroll so passing the bar mid-scroll doesn't seek. */
const SCROLL_COOLDOWN_MS = 250;

/**
 * Ref for a seek bar the wheel should move along: up or away goes forward by one seek step. The time
 * is read when the wheel turns, so the controls don't re-render as the video plays.
 */
export function useWheelSeek<T extends HTMLElement = HTMLDivElement>(options: UseWheelSeekOptions) {
  const latest = useRef(options);
  latest.current = options;

  return useCallback((node: T | null) => {
    if (!node) return;
    const gesture = newWheelGesture();
    let lastScrollAt = Number.NEGATIVE_INFINITY;
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && node.contains(target)) return;
      lastScrollAt = performance.now();
    };
    const onWheel = (event: WheelEvent) => {
      const { enabled, step, duration, seekTo, currentTime } = latest.current;
      if (!enabled || !(duration > 0) || event.ctrlKey || event.metaKey) return;
      if (performance.now() - lastScrollAt < SCROLL_COOLDOWN_MS) return;
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
      const direction = wheelStep(gesture, delta, event.deltaMode, event.timeStamp);
      if (direction === 0) return;
      const now = currentTime ? currentTime() : usePlayerStore.getState().currentTime;
      seekTo(Math.min(duration, Math.max(0, now - direction * step)));
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      node.removeEventListener("wheel", onWheel);
    };
  }, []);
}

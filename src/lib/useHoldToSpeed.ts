import { useCallback, useEffect, useRef, useState } from "react";
import type { PlaybackRate } from "../store/usePlayerStore";

export interface HoldToSpeed {
  boosting: boolean;
  /** Speeds up from `current`; false when hold-to-speed is off or a hold is already on. */
  start: (current: PlaybackRate) => boolean;
  /** Puts back the speed from before the hold. */
  stop: () => void;
}

/**
 * Plays at `boostRate` while something is held, then returns to the speed from before. A player
 * keeps one, so a press on the video and a held key share it and never strand each other's speed.
 */
export function useHoldToSpeed(
  boostRate: PlaybackRate | null,
  setPlaybackRate: (rate: PlaybackRate) => void,
): HoldToSpeed {
  const [boosting, setBoosting] = useState(false);
  const previousRef = useRef<PlaybackRate | null>(null);

  const start = useCallback((current: PlaybackRate) => {
    if (boostRate === null || previousRef.current !== null) return false;
    previousRef.current = current;
    setBoosting(true);
    setPlaybackRate(boostRate);
    return true;
  }, [boostRate, setPlaybackRate]);

  const stop = useCallback(() => {
    const previous = previousRef.current;
    if (previous === null) return;
    previousRef.current = null;
    setBoosting(false);
    setPlaybackRate(previous);
  }, [setPlaybackRate]);

  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);
  // Gone mid-hold, the player still gets its own speed back.
  useEffect(() => () => stopRef.current(), []);

  return { boosting, start, stop };
}

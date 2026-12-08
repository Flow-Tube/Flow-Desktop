import { useCallback, useEffect, useMemo, useRef } from "react";
import { LONG_PRESS_MS } from "./pointerGesture";
import type { HoldToSpeed } from "./useHoldToSpeed";
import type { PlaybackRate } from "../store/usePlayerStore";

interface KeyHoldSpeedOptions {
  boost: HoldToSpeed;
  /** The speed now, which the hold returns to. */
  rate: PlaybackRate;
  /** What a short press does, run when the key comes up. */
  onTap: () => void;
  /** Whether a released key is the one being held. */
  isHoldKey: (event: KeyboardEvent) => boolean;
}

/**
 * A key that speeds playback up while held, like a long press on the video. A short press still
 * does its own job, on release instead of on the way down. Leaving the window ends the hold.
 */
export function useKeyHoldSpeed({ boost, rate, onTap, isHoldKey }: KeyHoldSpeedOptions) {
  const holdRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; boosted: boolean } | null>(null);
  const latestRef = useRef({ boost, rate, onTap, isHoldKey });
  useEffect(() => {
    latestRef.current = { boost, rate, onTap, isHoldKey };
  });

  useEffect(() => {
    const finish = (tapped: boolean) => {
      const hold = holdRef.current;
      if (!hold) return;
      holdRef.current = null;
      if (hold.timer) {
        clearTimeout(hold.timer);
        if (tapped) latestRef.current.onTap();
      } else if (hold.boosted) {
        latestRef.current.boost.stop();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (holdRef.current && latestRef.current.isHoldKey(event)) finish(true);
    };
    const abandon = () => finish(false);
    const onVisibility = () => {
      if (document.hidden) finish(false);
    };
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", abandon);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", abandon);
      document.removeEventListener("visibilitychange", onVisibility);
      finish(false);
    };
  }, []);

  /** The key went down; repeats while it is held are ignored. */
  const press = useCallback(() => {
    if (holdRef.current) return;
    const hold: { timer: ReturnType<typeof setTimeout> | null; boosted: boolean } = { timer: null, boosted: false };
    hold.timer = setTimeout(() => {
      hold.timer = null;
      hold.boosted = latestRef.current.boost.start(latestRef.current.rate);
    }, LONG_PRESS_MS);
    holdRef.current = hold;
  }, []);

  const isHolding = useCallback(() => holdRef.current !== null, []);

  return useMemo(() => ({ press, isHolding }), [press, isHolding]);
}

import { useCallback, useEffect, useRef, useState } from "react";

import { useControlsHideDelayRef } from "../player/useControlsHideDelay";

/**
 * Player controls that show on pointer movement and hide after the chosen delay while playing,
 * taking the cursor with them. `pinned` keeps them up (paused, a menu open, scrubbing).
 */
export function useControlsAutoHide(pinned: boolean) {
  const [visible, setVisible] = useState(true);
  const timer = useRef<number | null>(null);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const delayRef = useControlsHideDelayRef();

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const reveal = useCallback(() => {
    setVisible(true);
    clear();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (!pinnedRef.current) setVisible(false);
    }, delayRef.current);
  }, [delayRef]);

  const hide = useCallback(() => {
    clear();
    if (!pinnedRef.current) setVisible(false);
  }, []);

  useEffect(() => {
    if (pinned) setVisible(true);
    else reveal();
  }, [pinned, reveal]);

  useEffect(() => clear, []);

  return { shown: visible || pinned, reveal, hide };
}

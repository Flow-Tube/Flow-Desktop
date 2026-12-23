import { useCallback, useEffect, useRef, useState } from "react";

/** Marks the button that mutes, whose own tap decides about the sound. */
export const SHORTS_MUTE_ATTR = "data-shorts-mute";

const FIRST_GESTURES = ["pointerdown", "keydown", "wheel"] as const;

export interface ShortsMute {
  muted: boolean;
  setMuted: (muted: boolean) => void;
  toggle: () => void;
  /** The mute key: does nothing when this very press has just turned the sound on. */
  toggleByKey: (event: Event) => void;
}

/**
 * Whether Shorts are muted. They start that way, as a page may only play with sound after a gesture, and
 * the first one of any kind turns the sound on. A tap on the mute button is left to the button: lifting
 * the mute on its press as well had its click mute again, with the sound already going.
 */
export function useShortsMute(): ShortsMute {
  const [muted, setMuted] = useState(true);
  const liftedBy = useRef<Event | null>(null);

  useEffect(() => {
    const stop = () => {
      for (const name of FIRST_GESTURES) window.removeEventListener(name, onGesture, true);
    };
    const onGesture = (event: Event) => {
      stop();
      if (event.target instanceof Element && event.target.closest(`[${SHORTS_MUTE_ATTR}]`)) return;
      liftedBy.current = event;
      setMuted(false);
    };
    for (const name of FIRST_GESTURES) window.addEventListener(name, onGesture, true);
    return stop;
  }, []);

  const toggle = useCallback(() => setMuted((value) => !value), []);
  const toggleByKey = useCallback((event: Event) => {
    if (liftedBy.current !== event) setMuted((value) => !value);
  }, []);
  return { muted, setMuted, toggle, toggleByKey };
}

import { useCallback, useEffect, useRef, useState } from "react";

import { createWindowFullscreenController, watchNativeFullscreen } from "../windowFullscreen";

/**
 * Native window fullscreen for the Movies & TV player, through its own controller. The YouTube
 * player only reacts when the window leaves a fullscreen it entered itself, so the two don't meet.
 * Closing the player leaves fullscreen too.
 */
export function useTitleFullscreen(): { fullscreen: boolean; toggle: () => void } {
  const controller = useRef(createWindowFullscreenController()).current;
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(false);
  fullscreenRef.current = fullscreen;

  useEffect(() => {
    let dispose: (() => void) | null = null;
    let gone = false;
    watchNativeFullscreen(controller, () => fullscreenRef.current, () => setFullscreen(false))
      .then((stop) => {
        if (gone) stop();
        else dispose = stop;
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      dispose?.();
      if (fullscreenRef.current) void controller.sync(false);
    };
  }, [controller]);

  const toggle = useCallback(() => {
    const next = !fullscreenRef.current;
    void controller.sync(next).then((applied) => {
      if (applied) setFullscreen(next);
    });
  }, [controller]);

  return { fullscreen, toggle };
}

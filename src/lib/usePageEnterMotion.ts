import { useLayoutEffect, useRef, type RefObject } from "react";
import { MOTION_EASE, motionMs } from "./motion";

export const PAGE_RISE_PX = 8;
/** How far a page reached by Back or Forward slides in from the side it came from. */
export const PAGE_SLIDE_PX = 24;

/** `fromX` slides the page in sideways from that offset instead of rising; only where it may move. */
export function pageEnterKeyframes(rise: boolean, fromX = 0): Keyframe[] {
  if (!rise) return [{ opacity: 0 }, { opacity: 1 }];
  const from = fromX ? `translateX(${fromX}px)` : `translateY(${PAGE_RISE_PX}px)`;
  return [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }];
}

/**
 * Where a page reached by a Back (-1) or Forward (1) step slides in from: the previous page
 * waits on the side the line starts from, mirrored in right-to-left.
 */
export function historySlideFromX(step: -1 | 0 | 1, rtl: boolean): number {
  return step * PAGE_SLIDE_PX * (rtl ? -1 : 1);
}

/*
  Fades the element in whenever `key` changes, and never on first mount, so the app
  opens still. Nothing animates out: keeping the old page mounted would double the
  render work. `rise` adds a small upward move for pages whose layout can take it, and
  `historyStep` makes such a page slide in sideways when Back (-1) or Forward (1) reached it.
*/
export function usePageEnterMotion(ref: RefObject<HTMLElement | null>, key: string, rise: boolean, historyStep: -1 | 0 | 1 = 0) {
  const shownKey = useRef(key);
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    if (shownKey.current === key) return;
    shownKey.current = key;
    const el = ref.current;
    if (!el || typeof el.animate !== "function") return;
    const duration = motionMs("--motion-page");
    if (duration <= 0) return;
    // Fast clicking restarts the fade rather than stacking a second one on top.
    running.current?.cancel();
    const fromX = historySlideFromX(historyStep, document.documentElement.dir === "rtl");
    running.current = el.animate(pageEnterKeyframes(rise, fromX), { duration, easing: MOTION_EASE });
  }, [key, rise, historyStep, ref]);
}

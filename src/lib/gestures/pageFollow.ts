import { MOTION_EASE, prefersReducedMotion } from "../motion";
import { IS_LINUX_RUNTIME } from "../platform";
import { PAGE_PANE_ID, badgeSide } from "./swipeBadge";
import { SWIPE_FULL_PX, SWIPE_LINE, rubberBand } from "./swipeModel";
import type { SwipeView } from "./useSwipeNavigation";

/** The furthest the page moves with the fingers. */
export const PAGE_FOLLOW_PX = 28;
const CANCEL_MS = 220;

/** How far the page has moved with the fingers at `progress` of the way to the line. */
export function pageFollowShift(progress: number): number {
  return rubberBand(progress * SWIPE_LINE * SWIPE_FULL_PX, PAGE_FOLLOW_PX, 0.35);
}

/**
 * Moves the page pane a little with the fingers, with growing resistance, and springs it back on
 * cancel. On a commit it lets go at once, so the new page's own entry (usePageEnterMotion) runs.
 * Not on Linux, where moving the whole pane every frame costs WebKitGTK a layer, nor with reduced
 * motion.
 */
export function createPageFollow(): SwipeView {
  let pane: HTMLElement | null = null;
  return {
    update: (delta, progress) => {
      if (IS_LINUX_RUNTIME || prefersReducedMotion()) return;
      pane ??= document.getElementById(PAGE_PANE_ID);
      if (!pane) return;
      const towardFingers = badgeSide(delta, document.documentElement.dir === "rtl") === "left" ? 1 : -1;
      pane.style.willChange = "transform";
      pane.style.transform = `translateX(${towardFingers * pageFollowShift(progress)}px)`;
    },
    end: (outcome) => {
      if (!pane) return;
      const moved = pane.style.transform;
      pane.style.transform = "";
      pane.style.willChange = "";
      if (outcome === "cancel" && moved && typeof pane.animate === "function") {
        pane.animate([{ transform: moved }, { transform: "none" }], { duration: CANCEL_MS, easing: MOTION_EASE });
      }
      pane = null;
    },
  };
}

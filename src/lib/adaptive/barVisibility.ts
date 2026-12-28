import { useLayoutEffect, useSyncExternalStore, type RefObject } from "react";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS } from "../settings/schema";
import { moveDockedBars } from "./dockedBars";
import { IS_ADAPTIVE_LAYOUT } from "./runtime";

/*
  The bottom bar makes room while someone scrolls down a long way in one go, and is back as soon as they
  stop or scroll up. The page's scroller reports its movement here and the bar reads it. "Hide navigation
  bar on scroll" in Settings keeps it in place.
*/

const staysPut = () => useAppSettingsStore.getState().values[SETTINGS.HIDE_NAV_ON_SCROLL] === "false";

/** About two thirds of a phone's screen: less is reading on, not leaving the top behind. */
export const HIDE_AFTER_PX = 480;
const SHOW_AFTER_PX = 8;
/** iOS reports a scroll every frame, momentum included, so a pause this long is a stop. */
export const STOPPED_AFTER_MS = 250;

let hidden = false;
/**
 * Whether the person scrolled since the page opened. Coming back to a page puts it where it was with one
 * long jump down, which is not theirs and can come late, once the list has loaded.
 */
let scrolledByHand = false;
const listeners = new Set<() => void>();

function setHidden(next: boolean) {
  const effective = next && !staysPut();
  if (hidden === effective) return;
  hidden = effective;
  moveDockedBars(effective);
  listeners.forEach((listener) => listener());
}

// Turning "Hide navigation bar on scroll" off immediately brings back and pins the bar.
useAppSettingsStore.subscribe((state) => {
  if (state.values[SETTINGS.HIDE_NAV_ON_SCROLL] === "false") {
    setHidden(false);
  }
});

/** Pure rule: given the scroll position and how far it has travelled one way, should the bar hide? */
export function nextBarHidden(
  wasHidden: boolean,
  scrollTop: number,
  delta: number,
  travelled: number,
): { hidden: boolean; travelled: number } {
  if (scrollTop <= 0) return { hidden: false, travelled: 0 };
  const sameDirection = travelled === 0 || Math.sign(travelled) === Math.sign(delta);
  const total = sameDirection ? travelled + delta : delta;
  if (total >= HIDE_AFTER_PX) return { hidden: true, travelled: total };
  if (total <= -SHOW_AFTER_PX) return { hidden: false, travelled: total };
  return { hidden: wasHidden, travelled: total };
}

const HAND_EVENTS = ["touchmove", "wheel", "keydown"] as const;

export function useReportBarVisibility(scroller: RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const container = scroller.current;
    if (!enabled || !container) return;
    let last = container.scrollTop;
    let travelled = 0;
    let stopped: number | undefined;
    const onStopped = () => {
      travelled = 0;
      setHidden(false);
    };
    const onHand = () => {
      scrolledByHand = true;
    };
    const onScroll = () => {
      window.clearTimeout(stopped);
      const top = container.scrollTop;
      if (staysPut() || !scrolledByHand) {
        last = top;
        onStopped();
        return;
      }
      stopped = window.setTimeout(onStopped, STOPPED_AFTER_MS);
      // Ignore iOS elastic rubber-band overscroll at the top or bottom edge, which otherwise
      // flips the bar back and forth and makes the page jump at the end of a list.
      if (top < 0) {
        last = 0;
        return;
      }
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      if (maxScroll > 0 && top >= maxScroll - 2) {
        last = top;
        return;
      }
      const next = nextBarHidden(hidden, top, top - last, travelled);
      last = top;
      travelled = next.travelled;
      setHidden(next.hidden);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    for (const event of HAND_EVENTS) container.addEventListener(event, onHand, { passive: true });
    return () => {
      window.clearTimeout(stopped);
      container.removeEventListener("scroll", onScroll);
      for (const event of HAND_EVENTS) container.removeEventListener(event, onHand);
      setHidden(false);
    };
  }, [scroller, enabled]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether the bottom bar is slid away by scrolling. */
export function useBarHidden(): boolean {
  return useSyncExternalStore(subscribe, () => hidden, () => false);
}

/** Shows the bar on a page just opened, until the person scrolls that page. */
export function revealBar() {
  scrolledByHand = false;
  setHidden(false);
}

export { IS_ADAPTIVE_LAYOUT as BAR_HIDING_ENABLED };

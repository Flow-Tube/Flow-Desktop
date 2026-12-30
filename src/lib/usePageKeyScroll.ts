import { useEffect, type RefObject } from "react";
import { keyboardFocusedElement, modalDialogOpen } from "./shortcuts/target";

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

const scrolls = (element: HTMLElement) => /auto|scroll/.test(getComputedStyle(element).overflowY);

/** The pane, or on pages that scroll a list of their own (Settings, History, playlists), the largest scroller in it. */
export function pageScroller(pane: HTMLElement): HTMLElement | null {
  if (scrolls(pane)) return pane;
  let largest: HTMLElement | null = null;
  let largestArea = 0;
  for (const element of pane.querySelectorAll<HTMLElement>('.overflow-y-auto, [style*="overflow"]')) {
    const area = element.clientWidth * element.clientHeight;
    if (area > largestArea && element.scrollHeight > element.clientHeight && scrolls(element)) {
      largest = element;
      largestArea = area;
    }
  }
  return largest;
}

/**
 * The browser scrolls whatever holds focus, and a page that just opened doesn't, so the scroll keys
 * did nothing until someone clicked in it. The first one now focuses the page, and the browser then
 * scrolls it as usual. A field, a dialog, or anything reached with the keyboard keeps its focus.
 */
export function usePageKeyScroll(paneRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!SCROLL_KEYS.has(event.key) || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const pane = paneRef.current;
      const active = document.activeElement;
      if (!pane || modalDialogOpen()) return;
      if (active instanceof HTMLElement && active !== document.body && active !== pane) {
        if (pane.contains(active) || keyboardFocusedElement(active)) return;
        if (!active.matches("a, button")) return;
      }
      const scroller = pageScroller(pane);
      if (!scroller || scroller === active) return;
      scroller.tabIndex = -1;
      scroller.style.outline = "none";
      scroller.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paneRef]);
}

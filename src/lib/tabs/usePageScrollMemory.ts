import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { NavigationType, useLocation, useNavigationType, type Location } from "react-router-dom";
import { activeTab, useTabsStore } from "../../store/useTabsStore";
import { isRailReturn, lastVisitKey } from "./railReturn";
import { readScroll, recalledScroll, rememberScroll, restoreScroll, AT_TOP, type SavedScroll } from "./scrollMemory";

const SETTLE_MS = 120;

/** The scope of the page pane that `PageWrapper` gives every routed page. */
export const PAGE_SCROLL_SCOPE = "page";
/** The scope of a page's own scrolling list, on pages whose pane doesn't scroll. */
export const LIST_SCROLL_SCOPE = "list";

/**
 * The memory key of the place the page at `location` opens on: its own on Back, Forward and tab
 * switches, the tab's last visit to the page for a rail link, and none for anything new.
 */
export function placeKey(scope: string, location: Location, navigationType: NavigationType): string | null {
  if (navigationType === NavigationType.Pop) return `${scope}:${location.key}`;
  if (!isRailReturn(location.state)) return null;
  const tab = activeTab(useTabsStore.getState());
  const lastKey = lastVisitKey(tab.entries, tab.index, location.pathname + location.search);
  return lastKey ? `${scope}:${lastKey}` : null;
}

/** Where the page at `location` opens: its saved place on a return, else the top. */
export function savedPlace(scope: string, location: Location, navigationType: NavigationType): SavedScroll {
  const key = placeKey(scope, location, navigationType);
  return key ? recalledScroll(key) : AT_TOP;
}

/**
 * Saves where `scrollerRef` was scrolled for each history entry, and brings it back on Back,
 * Forward and tab switches, and from a side rail link where the tab last showed that page;
 * anything else new starts at the top. `scope` keeps two scrollers of the
 * same page, such as the page pane and a list with its own scroll, apart. `ready` is false while
 * the scroller isn't rendered yet, as behind a page's loading skeleton.
 */
export function usePageScrollMemory(scrollerRef: RefObject<HTMLElement | null>, scope: string, ready = true): void {
  const location = useLocation();
  const navigationType = useNavigationType();

  /*
    Set before paint: removing the outgoing page clamps the scroll and fires a
    scroll event, which must not overwrite the offset saved for that page.
  */
  const entryKeyRef = useRef(location.key);
  useLayoutEffect(() => {
    entryKeyRef.current = location.key;
  }, [location.key]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let pending: number | undefined;
    const save = () => {
      window.clearTimeout(pending);
      pending = undefined;
      rememberScroll(`${scope}:${entryKeyRef.current}`, readScroll(scroller));
    };
    // Reading the cards on screen takes layout reads, so it waits for the scroll to settle; a
    // click or key that may open another page saves at once, before that page replaces this one.
    const onScroll = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(save, SETTLE_MS);
    };
    const flush = () => {
      if (pending !== undefined) save();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointerdown", flush, true);
    window.addEventListener("keydown", flush, true);
    return () => {
      // No save here: on unmount the page is already gone and would read as the top.
      window.clearTimeout(pending);
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", flush, true);
      window.removeEventListener("keydown", flush, true);
    };
  }, [scrollerRef, scope, ready]);

  const pagePath = location.pathname + location.search;
  const previousPagePathRef = useRef(pagePath);
  useEffect(() => {
    const scroller = scrollerRef.current;
    const samePage = previousPagePathRef.current === pagePath;
    previousPagePathRef.current = pagePath;
    if (!scroller) return;
    const key = `${scope}:${location.key}`;
    // A replace that only swaps state (a filter, a resolved id) is still the same page.
    if (navigationType === NavigationType.Replace && samePage) {
      rememberScroll(key, readScroll(scroller));
      return;
    }
    return restoreScroll(scroller, savedPlace(scope, location, navigationType));
  }, [location, navigationType, pagePath, scrollerRef, scope, ready]);
}

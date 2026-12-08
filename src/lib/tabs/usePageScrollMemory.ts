import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router-dom";
import { recalledScroll, rememberScroll, restoreScroll } from "./scrollMemory";

/**
 * Saves where `scrollerRef` was scrolled for each history entry, and brings it back on Back,
 * Forward and tab switches; anything new starts at the top. `scope` keeps two scrollers of the
 * same page, such as the page pane and a list with its own scroll, apart.
 */
export function usePageScrollMemory(scrollerRef: RefObject<HTMLElement | null>, scope: string): void {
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
    const onScroll = () => rememberScroll(`${scope}:${entryKeyRef.current}`, scroller.scrollTop);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [scrollerRef, scope]);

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
      rememberScroll(key, scroller.scrollTop);
      return;
    }
    return restoreScroll(scroller, navigationType === NavigationType.Pop ? recalledScroll(key) : 0);
  }, [location.key, navigationType, pagePath, scrollerRef, scope]);
}

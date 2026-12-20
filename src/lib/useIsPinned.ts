import { useEffect, useState, type RefObject } from "react";
import { useScrollContainer } from "./useScrollContainer";

/**
 * Whether a `sticky top-0` bar has reached the top of the page's scroller. The observed area starts
 * a pixel below the scroller's top edge, so only a bar pinned to that edge is cut by it. WebKit
 * calls a cut bar not intersecting, so the ratio decides, and the 0 threshold reports a page shown
 * again already scrolled.
 */
export function useIsPinned(bar: RefObject<HTMLElement | null>): boolean {
  const scroller = useScrollContainer();
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const element = bar.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) =>
        setPinned(
          !!entry && entry.intersectionRatio > 0 && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0),
        ),
      { root: scroller?.current ?? null, rootMargin: "-1px 0px 0px 0px", threshold: [0, 1] },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [bar, scroller]);
  return pinned;
}

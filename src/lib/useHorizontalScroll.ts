import { useCallback, useEffect, useRef, useState } from "react";
import { isRtl } from "./direction";
import { createFrameScheduler, type FrameScheduler } from "./frameScheduler";

/** Whether less than one row width is left before the end. A row that does not fill its width is always there. */
export function nearScrollEnd(fromStart: number, travel: number, clientWidth: number): boolean {
  return travel - fromStart <= clientWidth;
}

/** A row that hasn't moved for this long has finished scrolling. */
const RTL_SETTLE_MS = 120;

/**
 * How far a row is scrolled, from its left side for the arrows and from its start for `nearScrollEnd`.
 * A right-to-left row starts at its right edge, where scrollLeft is 0, and goes negative.
 */
export function scrollOffsets(scrollLeft: number, travel: number, rtl: boolean): { fromLeft: number; fromStart: number } {
  return rtl ? { fromLeft: scrollLeft + travel, fromStart: -scrollLeft } : { fromLeft: scrollLeft, fromStart: scrollLeft };
}

/**
 * Which physical sides of a horizontal scroller still hide something, and a way to page toward them.
 * `watchWidth` is for arrows that always show: the row can change width without a render or a
 * window resize, as when the side rail folds.
 */
export function useHorizontalScroll<T extends HTMLElement>({ onNearEnd, watchWidth = false }: { onNearEnd?: () => void; watchWidth?: boolean } = {}) {
  const scrollRef = useRef<T>(null);
  const onNearEndRef = useRef(onNearEnd);
  onNearEndRef.current = onNearEnd;
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const settledRef = useRef<number | undefined>(undefined);

  const measure = useCallback(() => {
    window.clearTimeout(settledRef.current);
    const element = scrollRef.current;
    if (!element) return;
    const { scrollLeft, scrollWidth, clientWidth } = element;
    const travel = scrollWidth - clientWidth;
    const rtl = isRtl();
    const { fromLeft, fromStart } = scrollOffsets(scrollLeft, travel, rtl);
    setCanScrollLeft(fromLeft > 2);
    // 2px of slack so sub-pixel rounding cannot strand the right-hand arrow.
    setCanScrollRight(fromLeft < travel - 2);
    if (clientWidth <= 0 || !nearScrollEnd(fromStart, travel, clientWidth)) return;
    // WebKit throws a right-to-left row far ahead when it grows during a smooth scroll.
    if (rtl) settledRef.current = window.setTimeout(() => onNearEndRef.current?.(), RTL_SETTLE_MS);
    else onNearEndRef.current?.();
  }, []);

  /*
    Every trigger below reads scroll geometry, which forces layout. Coalescing
    them into one read per frame matters most for the scroll listener — it fired
    per event, unthrottled — and for the post-render re-measure, which used to be
    a `useLayoutEffect` with no dependency list and so forced a *synchronous*
    layout before paint on every render of any parent.
  */
  const schedulerRef = useRef<FrameScheduler | null>(null);
  if (schedulerRef.current === null) {
    schedulerRef.current = createFrameScheduler(() => measure());
  }
  const scheduler = schedulerRef.current;
  const scheduleMeasure = useCallback(() => scheduler.schedule(), [scheduler]);

  useEffect(() => () => {
    scheduler.cancel();
    window.clearTimeout(settledRef.current);
  }, [scheduler]);

  // No dependency list: re-measuring after every render is what keeps the arrows
  // right when items are added or removed.
  useEffect(scheduleMeasure);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    element.addEventListener("scroll", scheduleMeasure, { passive: true });
    window.addEventListener("resize", scheduleMeasure);
    const observer = watchWidth && typeof ResizeObserver === "function" ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(element);
    // Thumbnails land after mount and change scrollWidth without a re-render.
    const settle = window.setTimeout(scheduleMeasure, 200);

    return () => {
      element.removeEventListener("scroll", scheduleMeasure);
      window.removeEventListener("resize", scheduleMeasure);
      observer?.disconnect();
      window.clearTimeout(settle);
    };
  }, [scheduleMeasure, watchWidth]);

  const scrollByPage = useCallback((direction: -1 | 1) => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({
      left: element.scrollLeft + direction * element.clientWidth * 0.75,
      behavior: "smooth",
    });
  }, []);

  return { scrollRef, canScrollLeft, canScrollRight, scrollByPage };
}

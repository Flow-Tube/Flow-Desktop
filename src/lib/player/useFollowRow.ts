import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { prefersReducedMotion } from "../motion";

/** Marks the row to follow. */
export const FOLLOWED_ROW = { "data-followed-row": "" };

export type RowPlace = "above" | "below" | null;

type Span = Pick<DOMRect, "top" | "bottom">;

/** Where a row is when more than half of it is out of the box, null while it is in view. */
export function rowPlace(row: Span, box: Span): RowPlace {
  const middle = (row.top + row.bottom) / 2;
  if (middle < box.top) return "above";
  return middle > box.bottom ? "below" : null;
}

/**
 * Keeps a list on its followed row: it opens with the row in the middle, and when another row takes
 * over it scrolls there only if the last one was in view, so a list being browsed or dragged stays
 * put. Returns which way the row went when it is out of view, and a way back to it.
 */
export function useFollowRow(scrollerRef: RefObject<HTMLElement | null>, rowKey: string | null, held: RefObject<boolean>) {
  const [away, setAway] = useState<RowPlace>(null);
  const wasInView = useRef(true);
  const placed = useRef(false);
  // A smooth scroll passes through positions where the row is still out of view.
  const travelling = useRef(false);

  const find = useCallback(() => {
    const scroller = scrollerRef.current;
    const row = scroller?.querySelector<HTMLElement>("[data-followed-row]");
    // A list in a hidden tab has no size to place anything in.
    return scroller && row && scroller.clientHeight > 0 ? { scroller, row } : null;
  }, [scrollerRef]);

  const update = useCallback(() => {
    const found = find();
    if (!found) {
      setAway(null);
      return;
    }
    const place = rowPlace(found.row.getBoundingClientRect(), found.scroller.getBoundingClientRect());
    if (place && travelling.current) return;
    travelling.current = false;
    wasInView.current = place === null;
    setAway(place);
  }, [find]);

  const centre = useCallback(
    (smooth: boolean) => {
      const found = find();
      if (!found) return;
      const { scroller, row } = found;
      const box = scroller.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      const animated = smooth && !prefersReducedMotion();
      placed.current = true;
      travelling.current = animated;
      scroller.scrollTo({
        top: scroller.scrollTop + rect.top - box.top - (scroller.clientHeight - rect.height) / 2,
        behavior: animated ? "smooth" : "auto",
      });
      wasInView.current = true;
      setAway(null);
    },
    [find],
  );

  useLayoutEffect(() => {
    const found = find();
    if (!found) return;
    if (!placed.current) {
      centre(false);
      return;
    }
    const box = found.scroller.getBoundingClientRect();
    const rect = found.row.getBoundingClientRect();
    const whole = rect.top >= box.top && rect.bottom <= box.bottom;
    if (wasInView.current && !whole && !held.current) centre(true);
    else update();
  }, [rowKey, find, centre, update, held]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const takeOver = () => {
      travelling.current = false;
    };
    const inputs = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const input of inputs) scroller.addEventListener(input, takeOver, { passive: true });
    scroller.addEventListener("scroll", update, { passive: true });
    // Opening a tab gives the list its size, and a resized panel can hide the row.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (placed.current) update();
      else centre(false);
    });
    resized?.observe(scroller);
    return () => {
      for (const input of inputs) scroller.removeEventListener(input, takeOver);
      scroller.removeEventListener("scroll", update);
      resized?.disconnect();
    };
  }, [scrollerRef, update, centre]);

  const jump = useCallback(() => centre(true), [centre]);
  return { away, jump };
}

import { useCallback, useRef, useState } from "react";

/** About two shelf widths of cards on a wide window, so the first scroll never meets the end. */
export const SHELF_CHUNK = 24;

/**
 * How many of a shelf's items to render. A shelf can be handed hundreds (every Short in the
 * subscription feed, every followed channel), and mounting them all froze the page for as long
 * as that took. It opens on the first of them and grows as its end is scrolled near: pass
 * `onNearEnd` to the `ShelfScroller`. `atLeast` keeps an item further along rendered, such as
 * the selected one.
 */
export function useShelfWindow(total: number, atLeast = 0, chunk = SHELF_CHUNK) {
  const [count, setCount] = useState(chunk);
  const totalRef = useRef(total);
  totalRef.current = total;
  const onNearEnd = useCallback(() => {
    setCount((current) => (current < totalRef.current ? current + chunk : current));
  }, [chunk]);
  return { count: Math.min(Math.max(count, atLeast), total), onNearEnd };
}

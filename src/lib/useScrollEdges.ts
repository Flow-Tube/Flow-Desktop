import { useEffect, useState, type RefObject } from "react";

export interface ScrollEdges {
  /** Content is scrolled out of view above. */
  above: boolean;
  /** Content is waiting below the visible part. */
  below: boolean;
}

/** Sub-pixel scroll positions from zoom and fractional heights. */
const TOLERANCE_PX = 2;

export function scrollEdges(box: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">): ScrollEdges {
  return {
    above: box.scrollTop > TOLERANCE_PX,
    below: box.scrollTop + box.clientHeight < box.scrollHeight - TOLERANCE_PX,
  };
}

const NONE: ScrollEdges = { above: false, below: false };

/**
 * Which edges of a scroll box hide content. Scrollbars are hidden app-wide, so this is how a list
 * shows that it goes on. Re-reads on scroll and whenever the box or its content changes size, and
 * only re-renders when an edge flips.
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>(NONE);

  useEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const update = () => {
      const next = scrollEdges(box);
      setEdges((current) => (current.above === next.above && current.below === next.below ? current : next));
    };
    update();
    box.addEventListener("scroll", update, { passive: true });

    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    const observeSizes = () => {
      if (!resize) return;
      resize.disconnect();
      resize.observe(box);
      for (const child of Array.from(box.children)) resize.observe(child);
    };
    observeSizes();
    // A pane swap replaces the children, which the size observer would otherwise stop watching.
    const children = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      observeSizes();
      update();
    });
    children?.observe(box, { childList: true });

    return () => {
      box.removeEventListener("scroll", update);
      resize?.disconnect();
      children?.disconnect();
    };
  }, [ref]);

  return edges;
}

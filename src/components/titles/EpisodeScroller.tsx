import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Seasons longer than this scroll inside their own pane, so the page stays short. */
export const EPISODES_BEFORE_SCROLL = 6;

const FADE = "linear-gradient(to bottom, #000 calc(100% - 3rem), transparent)";

/**
 * Holds a season's episode list. A long season gets a fixed height and scrolls inside it, opening
 * at `startId` (the next episode to watch) rather than at episode 1, and fades its lower edge
 * while more episodes are below.
 */
export function EpisodeScroller({ count, startId, children }: { count: number; startId: string | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const capped = count > EPISODES_BEFORE_SCROLL;
  const [more, setMore] = useState(capped);

  const measure = () => {
    const pane = ref.current;
    if (pane) setMore(pane.scrollTop + pane.clientHeight < pane.scrollHeight - 4);
  };

  // Once per season (the parent keys it by season): marking an episode watched moves `startId`,
  // and the list mustn't jump under the pointer. Scrolls the pane only, as scrollIntoView would
  // move the page too; the pane is the rows' offset parent, so their offsetTop is inside it.
  const placed = useRef(false);
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!pane || !capped || placed.current) return;
    placed.current = true;
    if (!startId) return;
    const row = pane.querySelector<HTMLElement>(`[data-episode-id="${CSS.escape(startId)}"]`);
    if (row) pane.scrollTop = row.offsetTop - 8;
  }, [capped, startId]);

  useEffect(measure, [count]);

  if (!capped) return <>{children}</>;
  return (
    <div
      ref={ref}
      onScroll={measure}
      // The inset leaves room for a highlighted row's ring, which the scroll box would clip.
      className="relative -my-1 -me-2 -ms-1 max-h-[min(44rem,70vh)] overflow-y-auto py-1 pe-2 ps-1"
      style={more ? { maskImage: FADE, WebkitMaskImage: FADE } : undefined}
    >
      {children}
    </div>
  );
}

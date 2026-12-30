import { useEffect, useState, type RefObject } from "react";
import { useTabsStore } from "../../store/useTabsStore";

/** Long enough that crossing the bar on the way to something else shows nothing. */
export const HOVER_DELAY_MS = 400;
const TAB_ROW = '[data-tab-row^="tab:"]';

export interface HoveredTab {
  id: string;
  anchor: DOMRect;
}

/**
 * The tab in `bar` the pointer rests on, or that the keyboard moved to. The first takes a moment;
 * from there the next follows at once. A press, a menu, scrolling or Escape ends it until the
 * pointer reaches another tab.
 */
export function useHoveredTab(bar: RefObject<HTMLElement | null>): HoveredTab | null {
  const [hovered, setHovered] = useState<HoveredTab | null>(null);
  const tabs = useTabsStore((s) => s.tabs.length);

  // What is under the pointer after a tab opened or closed is another tab, or in another place.
  useEffect(() => setHovered(null), [tabs]);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over: Element | null = null;
    let shown = false;

    const show = (row: Element) => {
      shown = true;
      setHovered({ id: row.getAttribute("data-tab-row")!.slice("tab:".length), anchor: row.getBoundingClientRect() });
    };
    const hide = () => {
      clearTimeout(timer);
      shown = false;
      setHovered(null);
    };
    const moveTo = (row: Element | null) => {
      if (row === over) return;
      over = row;
      clearTimeout(timer);
      if (!row) hide();
      else if (shown) show(row);
      else timer = setTimeout(() => show(row), HOVER_DELAY_MS);
    };
    const rowAt = (target: EventTarget | null) => (target instanceof Element ? target.closest(TAB_ROW) : null);

    const onOver = (event: PointerEvent) => {
      // A finger has no hover, and a held button is a drag.
      if (event.pointerType !== "touch" && event.buttons === 0) moveTo(rowAt(event.target));
    };
    const onLeave = () => moveTo(null);
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) moveTo(rowAt(event.target));
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && hide();

    const stop = new AbortController();
    const { signal } = stop;
    element.addEventListener("pointerover", onOver, { signal });
    element.addEventListener("pointerleave", onLeave, { signal });
    element.addEventListener("focusin", onFocus, { signal });
    element.addEventListener("focusout", onLeave, { signal });
    element.addEventListener("pointerdown", hide, { signal });
    element.addEventListener("contextmenu", hide, { signal });
    element.addEventListener("scroll", hide, { signal, capture: true, passive: true });
    element.addEventListener("keydown", onKey, { signal });
    window.addEventListener("blur", hide, { signal });
    window.addEventListener("resize", hide, { signal });
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [bar]);

  return hovered;
}

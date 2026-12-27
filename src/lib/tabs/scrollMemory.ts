import { SCROLL_ANCHOR_ATTRIBUTE, firstShowingIndex } from "../useScrollAnchor";
import { BoundedMap } from "../boundedMap";

/** A card that was on screen, and how far below the scroller's top edge it sat. */
export interface ScrollMark {
  key: string;
  offset: number;
}

/** Where a page was left: its offset, and the first cards showing, which outlast the offset. */
export interface SavedScroll {
  top: number;
  marks: ScrollMark[];
}

export const AT_TOP: SavedScroll = { top: 0, marks: [] };

/** A few, so a card hidden since (a watched video, say) falls through to the one after it. */
const MARKS = 3;

/**
 * Long enough for a feed that loads again to arrive, short enough that a page never moves
 * by itself long after the viewer looked away from it.
 */
const RESTORE_WINDOW_MS = 8_000;

/** Kept out of any store: a scroll must never re-render. */
const saved = new BoundedMap<string, SavedScroll>(500);

export function rememberScroll(key: string, scroll: SavedScroll): void {
  saved.set(key, scroll);
}

export function recalledScroll(key: string): SavedScroll {
  return saved.get(key) ?? AT_TOP;
}

const markSelector = `[${SCROLL_ANCHOR_ATTRIBUTE}]`;

/** Where `scroller` is now: its offset and the first marked cards showing below its top edge. */
export function readScroll(scroller: HTMLElement): SavedScroll {
  const top = scroller.scrollTop;
  if (top <= 0) return AT_TOP;
  const edge = scroller.getBoundingClientRect().top;
  const cards = scroller.querySelectorAll(markSelector);
  const marks: ScrollMark[] = [];
  for (let index = firstShowingIndex(cards, edge); index >= 0 && index < cards.length && marks.length < MARKS; index++) {
    const card = cards[index]!;
    const key = card.getAttribute(SCROLL_ANCHOR_ATTRIBUTE);
    if (key != null) marks.push({ key, offset: card.getBoundingClientRect().top - edge });
  }
  return { top, marks };
}

/** The offset that puts the first saved card still on the page back where it was, else the saved offset. */
export function restoreTarget(scroller: HTMLElement, scroll: SavedScroll): number {
  const edge = scroller.getBoundingClientRect().top;
  for (const mark of scroll.marks) {
    const card = scroller.querySelector(`[${SCROLL_ANCHOR_ATTRIBUTE}="${CSS.escape(mark.key)}"]`);
    if (card) return Math.max(0, Math.round(scroller.scrollTop + card.getBoundingClientRect().top - edge - mark.offset));
  }
  return scroll.top;
}

/**
 * Pages render after the route changes (cached feeds a frame or two later, fetched ones much
 * later), and shelves can arrive above the cards afterwards, so the place is out of reach or
 * moves at first. Puts it back each time the page changes size, until the viewer scrolls,
 * clicks or types, or the window runs out.
 */
export function restoreScroll(scroller: HTMLElement, scroll: SavedScroll): () => void {
  if (scroll.top <= 0) {
    scroller.scrollTo({ top: 0, left: 0 });
    return () => {};
  }

  const place = () => {
    const target = restoreTarget(scroller, scroll);
    if (Math.abs(scroller.scrollTop - target) >= 1) scroller.scrollTo({ top: target, left: 0 });
  };
  place();

  // A sideways swipe that went Back keeps sending wheel events after the page changed.
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) stop();
  };
  const userEvents = ["touchstart", "pointerdown", "keydown"] as const;
  const resizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
  const observeChildren = () => {
    for (const child of Array.from(scroller.children)) resizes?.observe(child);
  };
  // A page that suspends mounts its root later than the route change.
  const mounts = typeof MutationObserver === "undefined" ? null : new MutationObserver(observeChildren);
  observeChildren();
  mounts?.observe(scroller, { childList: true });

  let timer: number | undefined;
  const stop = () => {
    window.clearTimeout(timer);
    resizes?.disconnect();
    mounts?.disconnect();
    window.removeEventListener("wheel", onWheel, true);
    userEvents.forEach((name) => window.removeEventListener(name, stop, true));
  };
  timer = window.setTimeout(stop, RESTORE_WINDOW_MS);
  // On the window: a key pressed with the focus outside the page scrolls it too.
  window.addEventListener("wheel", onWheel, { capture: true, passive: true });
  userEvents.forEach((name) => window.addEventListener(name, stop, { capture: true, passive: true }));
  return stop;
}

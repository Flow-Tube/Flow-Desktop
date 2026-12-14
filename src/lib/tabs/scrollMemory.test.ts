// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SCROLL_ANCHOR_ATTRIBUTE } from "../useScrollAnchor";
import { AT_TOP, readScroll, restoreScroll, restoreTarget } from "./scrollMemory";

/**
 * A scroller whose top edge sits at 0, holding a column of 100 px cards. Card `i` sits at
 * `start + i * 100 - scrollTop` in the viewport, so scrolling moves them as a browser would.
 */
function scroller(keys: string[], { scrollTop = 0, start = 0 } = {}) {
  const box = document.createElement("div");
  let top = scrollTop;
  Object.defineProperty(box, "scrollTop", { get: () => top, set: (value: number) => (top = value) });
  box.scrollTo = vi.fn((options: ScrollToOptions) => {
    top = options.top ?? top;
  }) as typeof box.scrollTo;
  box.getBoundingClientRect = () => ({ top: 0, bottom: 600 }) as DOMRect;
  const page = document.createElement("div");
  box.append(page);
  const add = (cardKeys: string[], from: number) =>
    cardKeys.forEach((key, index) => {
      const card = document.createElement("div");
      card.setAttribute(SCROLL_ANCHOR_ATTRIBUTE, key);
      card.getBoundingClientRect = () => {
        const cardTop = from + index * 100 - top;
        return { top: cardTop, bottom: cardTop + 100 } as DOMRect;
      };
      page.append(card);
    });
  add(keys, start);
  return { box, page, add, get top() { return top; } };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("readScroll", () => {
  it("keeps the offset and the first three cards showing, with their distance from the top", () => {
    const { box } = scroller(["a", "b", "c", "d", "e"], { scrollTop: 250 });
    expect(readScroll(box)).toEqual({
      top: 250,
      marks: [
        { key: "c", offset: -50 },
        { key: "d", offset: 50 },
        { key: "e", offset: 150 },
      ],
    });
  });

  it("saves nothing to find at the top of the page", () => {
    expect(readScroll(scroller(["a", "b"]).box)).toBe(AT_TOP);
  });
});

describe("restoreTarget", () => {
  it("puts the saved card back where it was after a shelf arrived above it", () => {
    // "c" sat 50 px above the top edge at 250; a 300 px shelf above now starts the cards at 300.
    const { box } = scroller(["a", "b", "c", "d"], { start: 300 });
    expect(restoreTarget(box, { top: 250, marks: [{ key: "c", offset: -50 }] })).toBe(550);
  });

  it("falls through to the next saved card when one is gone", () => {
    const { box } = scroller(["a", "b", "d", "e"]);
    const target = restoreTarget(box, {
      top: 250,
      marks: [
        { key: "c", offset: -50 },
        { key: "d", offset: 50 },
      ],
    });
    // "d" is now the third card, at 200, and was 50 px below the top edge.
    expect(target).toBe(150);
  });

  it("uses the offset when none of the saved cards is on the page", () => {
    const { box } = scroller(["x", "y"]);
    expect(restoreTarget(box, { top: 420, marks: [{ key: "c", offset: 0 }] })).toBe(420);
  });
});

describe("restoreScroll", () => {
  const observers: { callback: () => void }[] = [];
  class FakeResizeObserver {
    constructor(public callback: () => void) {
      observers.push(this);
    }
    observe() {}
    disconnect() {
      observers.splice(observers.indexOf(this), 1);
    }
  }

  function withResizeObserver() {
    observers.length = 0;
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    return () => observers.forEach((observer) => observer.callback());
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("goes to the top for a page opened anew", () => {
    const page = scroller(["a"], { scrollTop: 300 });
    restoreScroll(page.box, AT_TOP);
    expect(page.top).toBe(0);
  });

  it("follows the saved card as the page fills in, then stops when the viewer scrolls", () => {
    const resized = withResizeObserver();
    const page = scroller([]);
    const stop = restoreScroll(page.box, { top: 250, marks: [{ key: "c", offset: -50 }] });
    // Nothing loaded yet: the offset is the best guess.
    expect(page.top).toBe(250);

    page.add(["a", "b", "c", "d"], 300);
    resized();
    expect(page.top).toBe(550);

    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
    page.add(["z"], 0);
    page.box.scrollTop = 600;
    resized();
    expect(page.top).toBe(600);
    stop();
  });

  it("keeps going through the sideways wheel events of a swipe Back", () => {
    const resized = withResizeObserver();
    const page = scroller([]);
    const stop = restoreScroll(page.box, { top: 250, marks: [{ key: "c", offset: -50 }] });
    window.dispatchEvent(new WheelEvent("wheel", { deltaX: 30, deltaY: 2 }));
    page.add(["a", "b", "c"], 300);
    resized();
    expect(page.top).toBe(550);
    stop();
  });

  it("gives up after the restore window", () => {
    vi.useFakeTimers();
    withResizeObserver();
    const page = scroller(["a"]);
    restoreScroll(page.box, { top: 250, marks: [] });
    expect(observers).toHaveLength(1);
    vi.advanceTimersByTime(8_000);
    expect(observers).toHaveLength(0);
  });
});

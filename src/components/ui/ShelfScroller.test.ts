// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHELF_CHUNK, useShelfWindow } from "../../lib/useShelfWindow";
import { ShelfScroller } from "./ShelfScroller";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARD_WIDTH = 160;
const ROW_WIDTH = 1300;

function Shelf({ total }: { total: number }) {
  const { count, onNearEnd } = useShelfWindow(total);
  return createElement(ShelfScroller, {
    onNearEnd,
    children: Array.from({ length: count }, (_, index) => createElement("div", { key: index, "data-card": "" })),
  });
}

describe.each([
  { dir: "ltr", towardEnd: 1, arrowAtStart: "right-0" },
  { dir: "rtl", towardEnd: -1, arrowAtStart: "left-0" },
])("a long $dir shelf", ({ dir, towardEnd, arrowAtStart }) => {
  let host: HTMLDivElement;
  let root: Root;

  const cards = () => host.querySelectorAll("[data-card]").length;
  const settle = () => act(() => vi.advanceTimersByTime(1000));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(ROW_WIDTH);
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(() => cards() * CARD_WIDTH);
    document.documentElement.dir = dir;
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    act(() => root.render(createElement(Shelf, { total: 300 })));
    settle();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.documentElement.removeAttribute("dir");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("opens on its first cards and stays there until it is scrolled", () => {
    expect(cards()).toBe(SHELF_CHUNK);
  });

  it("adds one more chunk when its end comes near", () => {
    const row = host.querySelector<HTMLElement>(".overflow-x-auto")!;
    row.scrollLeft = towardEnd * (SHELF_CHUNK * CARD_WIDTH - ROW_WIDTH);
    act(() => void row.dispatchEvent(new Event("scroll")));
    settle();
    expect(cards()).toBe(SHELF_CHUNK * 2);
  });

  it.runIf(dir === "rtl")("waits for the row to stop before adding cards", () => {
    const row = host.querySelector<HTMLElement>(".overflow-x-auto")!;
    for (const left of [2400, 2450, 2500]) {
      row.scrollLeft = -left;
      act(() => void row.dispatchEvent(new Event("scroll")));
      act(() => vi.advanceTimersByTime(60));
      expect(cards()).toBe(SHELF_CHUNK);
    }
    settle();
    expect(cards()).toBe(SHELF_CHUNK * 2);
  });

  it("shows only the arrow toward its end while at the start", () => {
    const arrows = [...host.querySelectorAll("button")];
    expect(arrows).toHaveLength(1);
    expect(arrows[0]!.className).toContain(arrowAtStart);
  });
});

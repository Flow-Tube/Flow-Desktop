// @vitest-environment jsdom
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FOLLOWED_ROW, rowPlace, useFollowRow } from "./useFollowRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROW = 80;
const BOX = 400;
const ROWS = 60;

let host: HTMLElement;
let root: Root;
let scrollTop = 0;
let boxHeight = BOX;
const held = { current: false };
let result: ReturnType<typeof useFollowRow>;

function List({ current }: { current: number }) {
  const ref = useRef<HTMLDivElement>(null);
  result = useFollowRow(ref, String(current), held);
  return createElement(
    "div",
    { ref, "data-box": "" },
    Array.from({ length: ROWS }, (_, index) =>
      createElement("p", { key: index, "data-index": index, ...(index === current ? FOLLOWED_ROW : null) }),
    ),
  );
}

const render = (current: number) => act(async () => root.render(createElement(List, { current })));
const box = () => host.querySelector<HTMLElement>("[data-box]")!;
const scrollBy = (top: number) =>
  act(async () => {
    box().dispatchEvent(new Event("wheel"));
    scrollTop = top;
    box().dispatchEvent(new Event("scroll"));
  });

beforeEach(() => {
  scrollTop = 0;
  boxHeight = BOX;
  held.current = false;
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => boxHeight);
  vi.spyOn(HTMLElement.prototype, "scrollTop", "get").mockImplementation(() => scrollTop);
  HTMLElement.prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (typeof options !== "object") return;
    scrollTop = Math.min(Math.max(0, options.top ?? 0), ROWS * ROW - BOX);
    this.dispatchEvent(new Event("scroll"));
  } as typeof HTMLElement.prototype.scrollTo;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const index = this.dataset.index;
    if (index === undefined) return new DOMRect(0, 0, 300, boxHeight);
    return new DOMRect(0, Number(index) * ROW - scrollTop, 300, ROW);
  });
  vi.stubGlobal("DOMRect", class {
    top: number;
    bottom: number;
    constructor(_x: number, y: number, public width: number, public height: number) {
      this.top = y;
      this.bottom = y + height;
    }
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const centred = (index: number) => index * ROW - (BOX - ROW) / 2;

describe("useFollowRow", () => {
  it("opens with the row in the middle", async () => {
    await render(30);
    expect(scrollTop).toBe(centred(30));
    expect(result.away).toBeNull();
  });

  it("stays still while the next row is already in view, and follows one that isn't", async () => {
    await render(30);
    await render(31);
    expect(scrollTop).toBe(centred(30));
    await render(40);
    expect(scrollTop).toBe(centred(40));
  });

  it("leaves a list that was scrolled away alone, and jumps back when asked", async () => {
    await render(30);
    await scrollBy(0);
    expect(result.away).toBe("below");
    await render(31);
    expect(scrollTop).toBe(0);
    await act(async () => result.jump());
    expect(scrollTop).toBe(centred(31));
    expect(result.away).toBeNull();
    await scrollBy(4000);
    expect(result.away).toBe("above");
  });

  it("does not move while a row is being dragged", async () => {
    await render(30);
    held.current = true;
    await render(50);
    expect(scrollTop).toBe(centred(30));
  });

  it("waits for a hidden list to get its size", async () => {
    boxHeight = 0;
    await render(30);
    expect(scrollTop).toBe(0);
    expect(result.away).toBeNull();
    boxHeight = BOX;
    await render(31);
    expect(scrollTop).toBe(centred(31));
  });
});

it("counts a row as in view while half of it shows", () => {
  const list = { top: 100, bottom: 500 };
  expect(rowPlace({ top: 70, bottom: 150 }, list)).toBeNull();
  expect(rowPlace({ top: 30, bottom: 110 }, list)).toBe("above");
  expect(rowPlace({ top: 480, bottom: 560 }, list)).toBe("below");
});

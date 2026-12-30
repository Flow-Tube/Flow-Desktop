import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getString } from "../../lib/i18n/index";
import { CategoryChips } from "./CategoryChips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

describe("CategoryChips", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("hides scroll arrows when chips fit without overflow", () => {
    act(() => {
      root.render(createElement(CategoryChips, { categories: ["All", "Music", "Tech"] }));
    });
    expect(host.querySelector(`button[aria-label="${getString("shelf_scroll_left")}"]`)).toBeNull();
    expect(host.querySelector(`button[aria-label="${getString("shelf_scroll_right")}"]`)).toBeNull();
  });

  it("shows scroll arrows when chips overflow and scrolls on click", () => {
    act(() => {
      root.render(
        createElement(CategoryChips, {
          categories: ["All", "Group 1", "Group 2", "Group 3", "Group 4", "Group 5"],
        }),
      );
    });

    const scroller = host.querySelector(".overflow-x-auto") as HTMLDivElement;
    let scrollLeft = 0;
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 300 });
    Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 700 });
    Object.defineProperty(scroller, "scrollLeft", {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
      },
    });
    scroller.scrollTo = ((options?: ScrollToOptions) => {
      scrollLeft = options?.left ?? 0;
      scroller.dispatchEvent(new Event("scroll"));
    }) as typeof scroller.scrollTo;

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    const leftBtn = () => host.querySelector(`button[aria-label="${getString("shelf_scroll_left")}"]`) as HTMLButtonElement | null;
    const rightBtn = () => host.querySelector(`button[aria-label="${getString("shelf_scroll_right")}"]`) as HTMLButtonElement | null;

    expect(leftBtn()).toBeNull();
    expect(rightBtn()).not.toBeNull();

    act(() => {
      rightBtn()!.click();
    });

    expect(scrollLeft).toBeGreaterThan(0);
    expect(leftBtn()).not.toBeNull();

    act(() => {
      leftBtn()!.click();
    });

    expect(scrollLeft).toBe(0);
    expect(leftBtn()).toBeNull();
  });

  /** Gives the row a width jsdom has no layout for: 300 px showing of 700. */
  const overflow = (start: number) => {
    const scroller = host.querySelector(".overflow-x-auto") as HTMLDivElement;
    let scrollLeft = start;
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 300 });
    Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 700 });
    Object.defineProperty(scroller, "scrollLeft", { configurable: true, get: () => scrollLeft });
    scroller.scrollTo = ((options: ScrollToOptions) => {
      const rtl = document.documentElement.dir === "rtl";
      scrollLeft = Math.min(rtl ? 0 : 400, Math.max(rtl ? -400 : 0, options.left ?? 0));
      scroller.dispatchEvent(new Event("scroll"));
    }) as typeof scroller.scrollTo;
    act(() => void window.dispatchEvent(new Event("resize")));
    return () => scrollLeft;
  };
  const arrow = (key: "shelf_scroll_left" | "shelf_scroll_right") =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${getString(key)}"]`);

  it("starts at the right in right-to-left, with an arrow that goes left", () => {
    document.documentElement.dir = "rtl";
    try {
      act(() => root.render(createElement(CategoryChips, { categories: ["All", "Music"] })));
      const position = overflow(0);
      expect(arrow("shelf_scroll_right")).toBeNull();
      const left = arrow("shelf_scroll_left")!;
      expect(left.className).toContain("left-0");
      expect(left.innerHTML).not.toContain("rtl:");
      act(() => left.click());
      expect(position()).toBe(-225);
      act(() => arrow("shelf_scroll_left")!.click());
      expect(position()).toBe(-400);
      expect(arrow("shelf_scroll_left")).toBeNull();
      expect(arrow("shelf_scroll_right")).not.toBeNull();
    } finally {
      document.documentElement.removeAttribute("dir");
    }
  });

  it("hands keyboard focus to the other arrow at the end of the row", () => {
    act(() => root.render(createElement(CategoryChips, { categories: ["All", "Music"] })));
    overflow(200);
    const right = arrow("shelf_scroll_right")!;
    right.focus();
    act(() => right.click());
    expect(arrow("shelf_scroll_right")).toBeNull();
    expect(document.activeElement).toBe(arrow("shelf_scroll_left"));
  });
});

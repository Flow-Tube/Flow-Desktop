// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PinnedBar } from "./PinnedBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let report: (top: number, ratio?: number) => void = () => {};
let options: IntersectionObserverInit | undefined;

class FakeObserver {
  constructor(callback: IntersectionObserverCallback, init?: IntersectionObserverInit) {
    options = init;
    // What WebKit reports: a bar cut by the edge is "not intersecting", below the threshold of 1.
    report = (top, ratio = 1) =>
      callback(
        [
          {
            intersectionRatio: ratio,
            isIntersecting: ratio >= 1,
            boundingClientRect: { top } as DOMRectReadOnly,
            rootBounds: { top: 57 } as DOMRectReadOnly,
          } as IntersectionObserverEntry,
        ],
        this as unknown as IntersectionObserver,
      );
  }
  observe() {}
  disconnect() {}
}

let root: Root;
let container: HTMLElement;

beforeEach(async () => {
  globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(PinnedBar, null, "Chips")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const bar = () => container.firstElementChild as HTMLElement;

describe("PinnedBar", () => {
  it("watches from a pixel below the scroller's top, so only a pinned bar is cut", () => {
    expect(options?.rootMargin).toBe("-1px 0px 0px 0px");
    expect(options?.threshold).toEqual([0, 1]);
  });

  it("shows its line only once it has reached the top", async () => {
    expect(bar().className).toContain("border-transparent");
    expect(bar().className).not.toContain("bg-background");
    await act(async () => report(80));
    expect(bar().dataset.pinned).toBe("false");
    await act(async () => report(56, 0.982));
    expect(bar().dataset.pinned).toBe("true");
    expect(bar().className).toContain("border-outline-soft");
    expect(bar().className).toContain("bg-background");
    await act(async () => report(80));
    expect(bar().className).toContain("border-transparent");
    expect(bar().className).not.toContain("bg-background");
  });

  it("isn't pinned while its page is hidden", async () => {
    await act(async () => report(0, 0));
    expect(bar().dataset.pinned).toBe("false");
  });
});

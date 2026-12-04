// @vitest-environment jsdom
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scrollEdges, useScrollEdges, type ScrollEdges } from "./useScrollEdges";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("scrollEdges", () => {
  it("reports content hidden above and below", () => {
    expect(scrollEdges({ scrollTop: 0, clientHeight: 300, scrollHeight: 300 })).toEqual({ above: false, below: false });
    expect(scrollEdges({ scrollTop: 0, clientHeight: 300, scrollHeight: 420 })).toEqual({ above: false, below: true });
    expect(scrollEdges({ scrollTop: 60, clientHeight: 300, scrollHeight: 420 })).toEqual({ above: true, below: true });
    expect(scrollEdges({ scrollTop: 120, clientHeight: 300, scrollHeight: 420 })).toEqual({ above: true, below: false });
  });

  it("ignores the sub-pixel overflow a zoomed menu leaves", () => {
    expect(scrollEdges({ scrollTop: 1, clientHeight: 300, scrollHeight: 301.5 })).toEqual({ above: false, below: false });
  });
});

describe("useScrollEdges", () => {
  let host: HTMLDivElement;
  let root: Root;
  let seen: ScrollEdges[];

  function Probe() {
    const ref = useRef<HTMLDivElement>(null);
    seen.push(useScrollEdges(ref));
    return createElement("div", { ref, "data-testid": "box" });
  }

  const box = () => host.querySelector("div") as HTMLDivElement;
  const size = (scrollTop: number, scrollHeight: number) => {
    Object.defineProperty(box(), "clientHeight", { configurable: true, value: 300 });
    Object.defineProperty(box(), "scrollHeight", { configurable: true, value: scrollHeight });
    box().scrollTop = scrollTop;
  };

  beforeEach(() => {
    seen = [];
    host = document.createElement("div");
    root = createRoot(host);
  });
  afterEach(() => act(() => root.unmount()));

  it("follows scrolling, and re-renders only when an edge flips", () => {
    act(() => root.render(createElement(Probe)));
    expect(seen[seen.length - 1]).toEqual({ above: false, below: false });

    act(() => {
      size(0, 500);
      box().dispatchEvent(new Event("scroll"));
    });
    expect(seen[seen.length - 1]).toEqual({ above: false, below: true });
    const renders = seen.length;

    act(() => box().dispatchEvent(new Event("scroll")));
    expect(seen.length).toBe(renders);

    act(() => {
      size(200, 500);
      box().dispatchEvent(new Event("scroll"));
    });
    expect(seen[seen.length - 1]).toEqual({ above: true, below: false });
  });
});

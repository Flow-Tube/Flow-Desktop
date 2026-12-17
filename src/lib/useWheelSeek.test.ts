import { act, createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../store/usePlayerStore", () => ({ usePlayerStore: { getState: () => ({ currentTime: 100 }) } }));

import { useWheelSeek } from "./useWheelSeek";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useWheelSeek", () => {
  it("moves forward on a wheel up and back on a wheel down, one seek step at a time", () => {
    const seekTo = vi.fn();
    const bar = document.createElement("div");
    function Probe({ enabled }: { enabled: boolean }) {
      const ref = useWheelSeek({ enabled, step: 10, duration: 300, seekTo });
      useEffect(() => ref(bar), [ref]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe, { enabled: true })));
    const up = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
    bar.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    expect(seekTo).toHaveBeenLastCalledWith(110);
    act(() => root.render(createElement(Probe, { enabled: false })));
    const off = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
    bar.dispatchEvent(off);
    expect(off.defaultPrevented).toBe(false);
    expect(seekTo).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it("reads another player's time when given one", () => {
    const seekTo = vi.fn();
    const bar = document.createElement("div");
    function Probe() {
      const ref = useWheelSeek({ enabled: true, step: 10, duration: 300, seekTo, currentTime: () => 40 });
      useEffect(() => ref(bar), [ref]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));
    bar.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, cancelable: true }));
    expect(seekTo).toHaveBeenLastCalledWith(30);
    act(() => root.unmount());
  });

  it("ignores wheel events right after the page scrolls so passing the bar doesn't skip", () => {
    const seekTo = vi.fn();
    const scroller = document.createElement("main");
    const bar = document.createElement("div");
    document.body.append(scroller, bar);
    function Probe() {
      const ref = useWheelSeek({ enabled: true, step: 10, duration: 300, seekTo });
      useEffect(() => ref(bar), [ref]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));

    scroller.dispatchEvent(new Event("scroll"));
    const midScroll = new WheelEvent("wheel", { deltaY: 100, cancelable: true, bubbles: true });
    bar.dispatchEvent(midScroll);
    expect(midScroll.defaultPrevented).toBe(false);
    expect(seekTo).not.toHaveBeenCalled();

    act(() => root.unmount());
    scroller.remove();
    bar.remove();
  });

  it("stops propagation when seeking so the page doesn't scroll underneath", () => {
    const seekTo = vi.fn();
    const parentWheel = vi.fn();
    const parent = document.createElement("div");
    const bar = document.createElement("div");
    parent.append(bar);
    parent.addEventListener("wheel", parentWheel);
    function Probe() {
      const ref = useWheelSeek({ enabled: true, step: 10, duration: 300, seekTo });
      useEffect(() => ref(bar), [ref]);
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));

    const ev = new WheelEvent("wheel", { deltaY: -100, cancelable: true, bubbles: true });
    bar.dispatchEvent(ev);
    expect(seekTo).toHaveBeenLastCalledWith(110);
    expect(parentWheel).not.toHaveBeenCalled();

    act(() => root.unmount());
  });
});

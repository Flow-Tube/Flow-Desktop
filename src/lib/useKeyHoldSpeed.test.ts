// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LONG_PRESS_MS } from "./pointerGesture";
import { useHoldToSpeed } from "./useHoldToSpeed";
import { useKeyHoldSpeed } from "./useKeyHoldSpeed";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("holding the play/pause key", () => {
  let root: Root;
  let rate = 1.25;
  const setRate = vi.fn((next: number) => {
    rate = next;
  });
  const onTap = vi.fn();
  let keys: ReturnType<typeof useKeyHoldSpeed>;
  let boost: ReturnType<typeof useHoldToSpeed>;

  function Probe({ boostRate }: { boostRate: number | null }) {
    boost = useHoldToSpeed(boostRate, setRate);
    keys = useKeyHoldSpeed({ boost, rate, onTap, isHoldKey: (event) => event.key === " " });
    return null;
  }
  const render = (boostRate: number | null = 2) => act(() => root.render(createElement(Probe, { boostRate })));
  const keyUp = (key = " ") => act(() => {
    window.dispatchEvent(new KeyboardEvent("keyup", { key }));
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    rate = 1.25;
    root = createRoot(document.createElement("div"));
    render();
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("acts on a tap when the key comes up, without speeding up", () => {
    act(() => keys.press());
    expect(onTap).not.toHaveBeenCalled();
    keyUp();
    expect(onTap).toHaveBeenCalledOnce();
    expect(setRate).not.toHaveBeenCalled();
  });

  it("speeds up while held and returns to the speed from before on release", () => {
    act(() => keys.press());
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(boost.boosting).toBe(true);
    expect(rate).toBe(2);
    act(() => keys.press());
    keyUp("k");
    expect(boost.boosting).toBe(true);
    keyUp();
    expect(rate).toBe(1.25);
    expect(boost.boosting).toBe(false);
    expect(onTap).not.toHaveBeenCalled();
  });

  it("ends the hold when the window loses focus", () => {
    act(() => keys.press());
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(rate).toBe(1.25);
    expect(keys.isHolding()).toBe(false);
  });

  it("gives the speed back when the player goes away mid-hold", () => {
    act(() => keys.press());
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    act(() => root.unmount());
    expect(rate).toBe(1.25);
    root = createRoot(document.createElement("div"));
  });

  it("never starts a second hold over one already on", () => {
    act(() => {
      expect(boost.start(1)).toBe(true);
    });
    act(() => {
      expect(boost.start(1)).toBe(false);
    });
  });
});

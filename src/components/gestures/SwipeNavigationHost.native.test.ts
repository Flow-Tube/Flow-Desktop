import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NavigationType } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEntry } from "../../lib/tabs/tabHistory";
import { useTabsStore } from "../../store/useTabsStore";
import type { TrackpadPhase } from "../../lib/gestures/trackpadNative";
import { SwipeNavigationHost } from "./SwipeNavigationHost";

const native = vi.hoisted(() => ({ onPhase: null as ((event: TrackpadPhase) => void) | null, ticks: 0 }));
vi.mock("../../lib/gestures/trackpadNative", () => ({
  HAS_TRACKPAD_PHASES: true,
  listenTrackpadPhases: (onPhase: (event: TrackpadPhase) => void) => {
    native.onPhase = onPhase;
    return () => {
      native.onPhase = null;
    };
  },
  hapticTick: () => {
    native.ticks += 1;
  },
}));

const phase = (name: TrackpadPhase["phase"], naturalScrolling = true) =>
  act(() => {
    native.onPhase?.({ phase: name, naturalScrolling });
  });

/** Runs any pending animation frame. */
const frame = () =>
  act(() => {
    vi.advanceTimersByTime(20);
  });

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let now = 1000;

/** Wheel events 16 ms apart, as a trackpad sends them. */
const swipe = (deltas: number[], target: EventTarget = document.body) => {
  for (const deltaX of deltas) {
    now += 16;
    const event = new WheelEvent("wheel", { deltaX, bubbles: true });
    Object.defineProperty(event, "timeStamp", { value: now });
    act(() => {
      target.dispatchEvent(event);
    });
  }
};

/** The fingers stop: no event for longer than a gesture's gap. */
const pause = () => {
  now += 400;
  act(() => {
    vi.advanceTimersByTime(400);
  });
};

const steady = (deltaX: number, steps: number) => Array.from({ length: steps }, () => deltaX);

describe("SwipeNavigationHost with macOS trackpad phases", () => {
  let root: Root;
  let go: ReturnType<typeof vi.fn<(delta: number) => void>>;
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [{ id: "t", entries: [createEntry("/"), createEntry("/feed"), createEntry("/next")], index: 1 }],
      activeId: "t",
      action: NavigationType.Pop,
      cause: "history",
    });
    vi.useFakeTimers();
    native.ticks = 0;
    go = vi.fn<(delta: number) => void>();
    useTabsStore.setState({ go });
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(SwipeNavigationHost)));
    // The backend has been heard from once, as it is after the first trackpad scroll.
    phase("began");
    phase("ended");
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("keeps a swipe alive while the fingers rest, and decides when they lift", () => {
    phase("began");
    swipe(steady(-12, 16));
    pause();
    expect(go).not.toHaveBeenCalled();
    phase("ended");
    expect(go).toHaveBeenCalledExactlyOnceWith(-1);
  });

  it("does not take fingers slowing down for a lift", () => {
    phase("began");
    swipe(steady(-14, 14));
    swipe([-12, -11, -10, -9, -8, -7, -6]);
    expect(go).not.toHaveBeenCalled();
    phase("ended");
    expect(go).toHaveBeenCalledExactlyOnceWith(-1);
  });

  it("taps once each time the swipe crosses the line", () => {
    phase("began");
    swipe(steady(-12, 16));
    frame();
    swipe(steady(8, 6));
    frame();
    expect(native.ticks).toBe(2);
    phase("ended");
    expect(go).not.toHaveBeenCalled();
  });

  it("never navigates from a mouse's sideways wheel", () => {
    swipe(steady(-12, 14));
    pause();
    expect(go).not.toHaveBeenCalled();
  });

  it("takes the fingers' touch even when it arrives after the first wheel events", () => {
    swipe(steady(-12, 3));
    phase("began");
    swipe(steady(-12, 14));
    phase("ended");
    expect(go).toHaveBeenCalledExactlyOnceWith(-1);
  });

  it("follows the fingers with natural scrolling off", () => {
    phase("began", false);
    swipe(steady(-12, 16));
    phase("ended");
    expect(go).toHaveBeenCalledExactlyOnceWith(1);
  });
});

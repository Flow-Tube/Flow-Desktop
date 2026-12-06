import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NavigationType } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEntry } from "../../lib/tabs/tabHistory";
import { useTabsStore } from "../../store/useTabsStore";
import { SwipeNavigationHost } from "./SwipeNavigationHost";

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

describe("SwipeNavigationHost", () => {
  let root: Root;
  let go: ReturnType<typeof vi.fn<(delta: number) => void>>;
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [{ id: "t", entries: [createEntry("/"), createEntry("/feed")], index: 1 }],
      activeId: "t",
      action: NavigationType.Pop,
      cause: "history",
    });
    vi.useFakeTimers();
    go = vi.fn<(delta: number) => void>();
    useTabsStore.setState({ go });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(createElement(SwipeNavigationHost)));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("goes back on lift after a long enough swipe to the right, ignoring its momentum", () => {
    swipe(steady(-12, 12));
    expect(go).not.toHaveBeenCalled();
    swipe([-11, -10, -9, -8, -7, -6, -5]);
    pause();
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-1);
  });

  it("does not let momentum alone carry a short swipe past the line", () => {
    swipe(steady(-6, 6));
    const coast = Array.from({ length: 40 }, (_, i) => -6 * 0.95 ** (i + 1));
    expect(coast.reduce((sum, px) => sum - px, 0)).toBeGreaterThan(80);
    swipe(coast);
    pause();
    expect(go).not.toHaveBeenCalled();
  });

  it("shows the badge at the start edge, then ends it as a commit", () => {
    swipe(steady(-12, 16));
    act(() => {
      vi.advanceTimersByTime(20);
    });
    const badge = document.querySelector<HTMLElement>(".swipe-edge");
    if (!badge) throw new Error("no badge");
    expect(badge.hidden).toBe(false);
    expect(badge.dataset.side).toBe("left");
    expect(badge.dataset.ready).toBe("true");
    pause();
    expect(go).toHaveBeenCalledOnce();
    expect(badge.hidden).toBe(true);
  });

  it("cancels when the fingers slide back before lifting", () => {
    swipe(steady(-12, 12));
    swipe(steady(6, 6));
    pause();
    expect(go).not.toHaveBeenCalled();
  });

  it("does nothing for a short slow swipe or where there is no page to go to", () => {
    swipe(steady(-3, 6));
    pause();
    expect(go).not.toHaveBeenCalled();
    swipe(steady(12, 14));
    pause();
    expect(go).not.toHaveBeenCalled();
  });

  it("leaves swipes over the player alone", () => {
    const player = document.createElement("div");
    player.id = "flow-player-root";
    document.body.append(player);
    swipe(steady(-12, 14), player);
    pause();
    expect(go).not.toHaveBeenCalled();
  });
});

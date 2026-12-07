// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSpeedFeedback } from "./useSpeedFeedback";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useSpeedFeedback", () => {
  let root: Root;
  let api: ReturnType<typeof useSpeedFeedback>;
  function Probe() {
    api = useSpeedFeedback();
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Probe)));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("shows a reading for a moment, and a new change restarts the wait", () => {
    act(() => api.show(1.25));
    expect(api.feedback).toMatchObject({ id: 1, rate: 1.25 });
    act(() => vi.advanceTimersByTime(1000));
    act(() => api.show(1.5));
    expect(api.feedback).toMatchObject({ id: 2, rate: 1.5 });
    act(() => vi.advanceTimersByTime(1000));
    expect(api.feedback?.rate).toBe(1.5);
    act(() => vi.advanceTimersByTime(201));
    expect(api.feedback).toBeNull();
  });

  it("clears at once when another reading takes its place", () => {
    act(() => api.show(2));
    act(() => api.clear());
    expect(api.feedback).toBeNull();
  });
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayOnStore } from "../../store/usePlayOnStore";
import { PLAY_ON_DROP_GRACE_MS, usePlayOnAvailable } from "./usePlayOn";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setAvailable(available: boolean) {
  usePlayOnStore.setState({
    status: { available, devices: {}, online: [] },
  });
}

describe("usePlayOnAvailable", () => {
  let root: Root;
  let value = false;

  function Probe() {
    value = usePlayOnAvailable();
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    usePlayOnStore.setState({ status: null });
    const host = document.createElement("div");
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("stays available across a brief reconnect drop and hides after a sustained disconnect", () => {
    setAvailable(true);
    act(() => root.render(createElement(Probe)));
    expect(value).toBe(true);

    // Transient disconnect when returning from background.
    act(() => setAvailable(false));
    expect(value).toBe(true);

    act(() => vi.advanceTimersByTime(PLAY_ON_DROP_GRACE_MS - 500));
    expect(value).toBe(true);

    // Reconnected within the grace window: never flickered off.
    act(() => setAvailable(true));
    expect(value).toBe(true);

    // Sustained disconnect past the grace window hides the button.
    act(() => setAvailable(false));
    act(() => vi.advanceTimersByTime(PLAY_ON_DROP_GRACE_MS));
    expect(value).toBe(false);
  });

  it("shows immediately when becoming available from an initial offline state", () => {
    setAvailable(false);
    act(() => root.render(createElement(Probe)));
    expect(value).toBe(false);

    act(() => setAvailable(true));
    expect(value).toBe(true);
  });
});

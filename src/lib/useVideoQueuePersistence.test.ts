// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VideoSummary } from "../types/video";

const saveVideoQueueState = vi.fn(async (_state: string) => {});
const clearVideoQueueState = vi.fn(async () => {});
let deepFlow = false;
vi.mock("./streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));
vi.mock("./api/videoQueue", () => ({
  saveVideoQueueState: (state: string) => saveVideoQueueState(state),
  clearVideoQueueState: () => clearVideoQueueState(),
}));
vi.mock("./deepFlow", async (original) => ({ ...(await original<object>()), isDeepFlowCurrentlyActive: () => deepFlow }));

const { usePlayerStore } = await import("../store/usePlayerStore");
const { useVideoQueuePersistence } = await import("./useVideoQueuePersistence");
const { runBeforeProfileSwitch } = await import("./profiles/beforeSwitch");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const player = () => usePlayerStore.getState();
const lastSaved = () => JSON.parse(saveVideoQueueState.mock.lastCall![0]) as { currentVideoId: string };

let root: Root;
beforeEach(async () => {
  vi.useFakeTimers();
  deepFlow = false;
  player().clearQueue();
  saveVideoQueueState.mockClear();
  clearVideoQueueState.mockClear();
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      createElement(function Probe() {
        useVideoQueuePersistence();
        return null;
      }),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe("useVideoQueuePersistence", () => {
  it("writes nothing at launch, and one save for a burst of changes", () => {
    vi.advanceTimersByTime(10_000);
    expect(clearVideoQueueState).not.toHaveBeenCalled();
    player().setQueue(["a", "b", "c"].map(video), 0);
    player().playNext();
    vi.advanceTimersByTime(5_000);
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    expect(lastSaved().currentVideoId).toBe("b");
  });

  it("keeps the saved queue when the player closes, with a change that was still waiting", () => {
    player().setQueue(["a", "b", "c"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    player().playNext();
    player().dismissVideoPlayer();
    vi.advanceTimersByTime(5_000);
    expect(lastSaved().currentVideoId).toBe("b");
    expect(clearVideoQueueState).not.toHaveBeenCalled();
  });

  it("drops it once a video plays on its own", () => {
    player().setQueue(["a", "b"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    player().setQueue([video("x")], 0);
    vi.advanceTimersByTime(5_000);
    expect(clearVideoQueueState).toHaveBeenCalledTimes(1);
  });

  it("saves at once before a profile switch and when the window closes", async () => {
    player().setQueue(["a", "b"].map(video), 0);
    const switching = runBeforeProfileSwitch();
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    await switching;
    player().playNext();
    window.dispatchEvent(new Event("beforeunload"));
    expect(lastSaved().currentVideoId).toBe("b");
  });

  it("flushes pending saves when the app backgrounds on pagehide or visibilitychange", () => {
    player().setQueue(["a", "b", "c"].map(video), 0);
    window.dispatchEvent(new Event("pagehide"));
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    expect(lastSaved().currentVideoId).toBe("a");

    player().playNext();
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
    } finally {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
    expect(saveVideoQueueState).toHaveBeenCalledTimes(2);
    expect(lastSaved().currentVideoId).toBe("b");
  });

  it("saves nothing during Deep Flow", () => {
    deepFlow = true;
    player().setQueue(["a", "b"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    expect(saveVideoQueueState).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VideoSummary } from "../types/video";

const saveVideoQueueState = vi.fn(async (_key: string, _videoId: string, _state: string) => {});
const clearVideoQueueState = vi.fn(async (_videoId: string) => {});
let deepFlow = false;
vi.mock("./streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));
vi.mock("./api/videoQueue", () => ({
  saveVideoQueueState: (...args: [string, string, string]) => saveVideoQueueState(...args),
  clearVideoQueueState: (videoId: string) => clearVideoQueueState(videoId),
}));
vi.mock("./deepFlow", async (original) => ({ ...(await original<object>()), isDeepFlowCurrentlyActive: () => deepFlow }));

const { usePlayerStore } = await import("../store/usePlayerStore");
const { startPlay } = await import("../store/usePrivatePlayStore");
const { useVideoQueuePersistence } = await import("./useVideoQueuePersistence");
const { useAppSettingsStore } = await import("../store/useAppSettingsStore");
const { SETTINGS } = await import("./settings/schema");
const { runBeforeProfileSwitch } = await import("./profiles/beforeSwitch");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const player = () => usePlayerStore.getState();
const lastSaved = () => saveVideoQueueState.mock.lastCall!.slice(0, 2);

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
    expect(lastSaved()).toEqual(["video:a", "b"]);
  });

  it("keeps the saved queue when the player closes, with a change that was still waiting", () => {
    player().setQueue(["a", "b", "c"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    player().playNext();
    player().dismissVideoPlayer();
    vi.advanceTimersByTime(5_000);
    expect(lastSaved()).toEqual(["video:a", "b"]);
    expect(clearVideoQueueState).not.toHaveBeenCalled();
  });

  it("saves each queue under its own name, with the video playing from it", () => {
    const context = { id: "PL", title: "List", editable: false, reorderable: false };
    player().setQueue(["a", "b"].map(video), 1, context);
    vi.advanceTimersByTime(5_000);
    expect(lastSaved()).toEqual(["list:PL", "b"]);
    player().setQueue(["c", "d"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    expect(lastSaved()).toEqual(["video:c", "c"]);
  });

  it("saves for Home's row alone, and nothing with both Continue watching settings off", () => {
    const set = (key: string, value: string) =>
      useAppSettingsStore.setState((s) => ({ values: { ...s.values, [key]: value } }));
    set(SETTINGS.MINI_PLAYER_CONTINUE_WATCHING_ENABLED, "false");
    player().setQueue(["a", "b"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    set(SETTINGS.CONTINUE_WATCHING_ENABLED, "false");
    player().playNext();
    vi.advanceTimersByTime(5_000);
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    set(SETTINGS.MINI_PLAYER_CONTINUE_WATCHING_ENABLED, "true");
    set(SETTINGS.CONTINUE_WATCHING_ENABLED, "true");
  });

  it("ends the link to a queue once a video plays on its own", () => {
    player().setQueue(["a", "b"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    player().setQueue([video("x")], 0);
    vi.advanceTimersByTime(5_000);
    expect(clearVideoQueueState.mock.calls).toEqual([["x"]]);
  });

  it("saves at once before a profile switch and when the window closes", async () => {
    player().setQueue(["a", "b"].map(video), 0);
    const switching = runBeforeProfileSwitch();
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    await switching;
    player().playNext();
    window.dispatchEvent(new Event("beforeunload"));
    expect(lastSaved()).toEqual(["video:a", "b"]);
  });

  it("flushes pending saves when the app backgrounds on pagehide or visibilitychange", () => {
    player().setQueue(["a", "b", "c"].map(video), 0);
    window.dispatchEvent(new Event("pagehide"));
    expect(saveVideoQueueState).toHaveBeenCalledTimes(1);
    expect(lastSaved()).toEqual(["video:a", "a"]);

    player().playNext();
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
    } finally {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
    expect(saveVideoQueueState).toHaveBeenCalledTimes(2);
    expect(lastSaved()).toEqual(["video:a", "b"]);
  });

  it("saves nothing for a video played incognito", () => {
    startPlay("video", true, () => player().setQueue([video("a")], 0));
    player().addToQueue(video("b"));
    vi.advanceTimersByTime(5_000);
    expect(saveVideoQueueState).not.toHaveBeenCalled();
    player().setQueue(["c", "d"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    expect(lastSaved()).toEqual(["video:c", "c"]);
  });

  it("saves nothing during Deep Flow", () => {
    deepFlow = true;
    player().setQueue(["a", "b"].map(video), 0);
    vi.advanceTimersByTime(5_000);
    expect(saveVideoQueueState).not.toHaveBeenCalled();
  });
});

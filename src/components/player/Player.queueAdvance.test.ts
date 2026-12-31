import { createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayerStore } from "../../store/usePlayerStore";
import { useUiStore } from "../../store/useUiStore";
import type { VideoSummary } from "../../types/video";
import { Player } from "./Player";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  Channel: class {},
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../../lib/streamResolution", () => ({ prefetchStreamInfo: () => {}, primeStreamInfo: () => {} }));

const SOURCE_MS = 40;
const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c", durationSeconds: 100 });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let ended = false;
let played: { src: string | null; ended: boolean }[] = [];
let root: Root;
let host: HTMLDivElement;

/** As FlowPlayerCore does: the old source is dropped an effect later, the new one arrives after that. */
function Harness() {
  const id = usePlayerStore((state) => state.currentVideo?.id ?? null);
  const [source, setSource] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    setSource(null);
    if (!id) return;
    const timer = setTimeout(() => {
      ended = false;
      setSource({ id, url: `http://127.0.0.1/${id}.mp4` });
    }, SOURCE_MS);
    return () => clearTimeout(timer);
  }, [id]);
  return createElement(Player, {
    src: source?.url ?? null,
    sourceVideoId: source?.id ?? null,
    title: id ?? "",
    sourceMode: "direct",
    onEnded: () => usePlayerStore.getState().playNext(true),
  });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  ended = false;
  played = [];
  vi.spyOn(HTMLMediaElement.prototype, "ended", "get").mockImplementation(() => ended);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    played.push({ src: this.getAttribute("src"), ended });
    setTimeout(() => this.dispatchEvent(new Event("playing")), 0);
    return Promise.resolve();
  });
  usePlayerStore.getState().setQueue([video("a"), video("b")], 0);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  root.render(createElement(MemoryRouter, null, createElement(Harness)));
  await vi.waitFor(() => expect(usePlayerStore.getState().playbackStartedVideoId).toBe("a"), { timeout: 8_000 });
});

afterEach(() => {
  root.unmount();
  host.remove();
  usePlayerStore.getState().clearQueue();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the queue moving on when a video ends", () => {
  it("never restarts the finished video, and starts the next one when its source arrives", async () => {
    const element = host.querySelector("video")!;
    played = [];
    ended = true;
    // The media element fires both in one task, with a microtask checkpoint in between.
    element.dispatchEvent(new Event("pause"));
    await Promise.resolve();
    element.dispatchEvent(new Event("ended"));
    await pause(SOURCE_MS / 2);

    expect(usePlayerStore.getState().currentVideo?.id).toBe("b");
    expect(played).toEqual([]);
    expect(usePlayerStore.getState().playbackStartedVideoId).toBeNull();

    await vi.waitFor(() => expect(usePlayerStore.getState().playbackStartedVideoId).toBe("b"), { timeout: 4_000 });
    expect(played.every((call) => call.src === "http://127.0.0.1/b.mp4" && !call.ended)).toBe(true);
  });

  it("says so when the system refuses to start the next one", async () => {
    const showToast = vi.spyOn(useUiStore.getState(), "showToast").mockImplementation(() => {});
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new DOMException("refused", "NotAllowedError"));
    usePlayerStore.getState().playNext();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith({ message: expect.stringContaining("Press Play") }), { timeout: 4_000 });
    expect(usePlayerStore.getState().isPlaying).toBe(false);
  });
});

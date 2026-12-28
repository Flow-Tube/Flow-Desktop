import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayerStore } from "../../store/usePlayerStore";

type Handler = (event: string, data: unknown) => void;
const hls = vi.hoisted(() => ({ loads: [] as string[], startLoads: 0, destroyed: 0, onError: null as Handler | null }));

vi.mock("hls.js", async (original) => {
  const { default: Real } = await original<typeof import("hls.js")>();
  class FakeHls {
    static isSupported = () => true;
    static Events = Real.Events;
    static ErrorTypes = Real.ErrorTypes;
    static ErrorDetails = Real.ErrorDetails;
    static DefaultConfig = Real.DefaultConfig;
    allAudioTracks = [];
    levels = [];
    on(event: string, handler: Handler) {
      if (event === Real.Events.ERROR) hls.onError = handler;
    }
    loadSource(url: string) {
      hls.loads.push(url);
    }
    startLoad() {
      hls.startLoads += 1;
    }
    attachMedia() {}
    destroy() {
      hls.destroyed += 1;
    }
  }
  return { ...(await original<typeof import("hls.js")>()), default: FakeHls };
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  Channel: class {},
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../../lib/streamResolution", () => ({ prefetchStreamInfo: () => {}, primeStreamInfo: () => {} }));

const { Player } = await import("./Player");
const PLAYLIST = "http://127.0.0.1/live.m3u8";
const onRetrySource = vi.fn();
let root: Root;
let host: HTMLDivElement;

const playlistFails = (code: number) =>
  hls.onError?.("hlsError", {
    type: "networkError",
    details: "manifestLoadError",
    fatal: true,
    response: { code, text: "Upstream Connect Timeout" },
  });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  Object.assign(hls, { loads: [], startLoads: 0, destroyed: 0, onError: null });
  onRetrySource.mockReset();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  usePlayerStore.getState().setQueue([{ id: "a", title: "a", channelName: "c", durationSeconds: 0 }], 0);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  root.render(
    createElement(
      MemoryRouter,
      null,
      createElement(Player, {
        src: null,
        sourceVideoId: "a",
        title: "a",
        sourceMode: "hls",
        hlsManifestUrl: PLAYLIST,
        isLive: true,
        onRetrySource,
      }),
    ),
  );
  await vi.waitFor(() => expect(hls.onError).not.toBeNull());
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  root.unmount();
  host.remove();
  usePlayerStore.getState().clearQueue();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a live playlist that fails to load", () => {
  it("is loaded again up to three times, then hands over to the next source", () => {
    for (const delay of [1000, 2000, 4000]) {
      const before = hls.loads.length;
      playlistFails(502);
      expect(hls.loads).toHaveLength(before);
      vi.advanceTimersByTime(delay);
      expect(hls.loads).toHaveLength(before + 1);
    }
    expect(new Set(hls.loads)).toEqual(new Set([PLAYLIST]));
    expect(hls.startLoads).toBe(0);
    expect(onRetrySource).not.toHaveBeenCalled();

    playlistFails(502);
    expect(onRetrySource).toHaveBeenCalledExactlyOnceWith("hls:fatal:manifestLoadError");
    expect(hls.destroyed).toBe(1);
  });

  it("hands over at once when the server took too long or refused the link", () => {
    vi.advanceTimersByTime(21_000);
    playlistFails(502);
    expect(hls.loads).toHaveLength(1);
    expect(onRetrySource).toHaveBeenCalledTimes(1);
  });

  it("does not load again after the player has gone", () => {
    playlistFails(502);
    root.render(null);
    vi.advanceTimersByTime(100);
    root.unmount();
    vi.advanceTimersByTime(5000);
    expect(hls.loads).toHaveLength(1);
  });
});

import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayerStore, videoFillsScreen, videoFillsWindow } from "../../store/usePlayerStore";
import { Player } from "./Player";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(async () => null),
  resized: [] as Array<() => void>,
  windowFullscreen: false,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  Channel: class {},
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    label: "main",
    isFullscreen: async () => mocks.windowFullscreen,
    onResized: async (handler: () => void) => {
      mocks.resized.push(handler);
      return () => {};
    },
  }),
}));
vi.mock("../../lib/streamResolution", () => ({ readStreamInfoEntry: () => null, prefetchStreamInfo: () => {}, primeStreamInfo: () => {} }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const press = async (key: string, shiftKey = false) => {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
  await settle();
};
const nativeCalls = () =>
  mocks.invoke.mock.calls.filter(([command]) => command === "set_player_fullscreen").map(([, args]) => args);
const shown = () => {
  const state = usePlayerStore.getState();
  return videoFillsWindow(state) ? "window" : videoFillsScreen(state) ? "screen" : "page";
};

let root: Root;
let host: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, "load").mockImplementation(() => {});
  vi.spyOn(media, "pause").mockImplementation(() => {});
  vi.spyOn(media, "play").mockImplementation(async () => {});
  mocks.resized.length = 0;
  mocks.windowFullscreen = false;
  usePlayerStore.getState().setQueue([{ id: "a", title: "a", channelName: "c", durationSeconds: 100 }], 0);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  root.render(
    createElement(
      MemoryRouter,
      null,
      createElement(Player, { src: "http://127.0.0.1/a.mp4", sourceVideoId: "a", title: "a", sourceMode: "direct" }),
    ),
  );
  await vi.waitFor(() => expect(mocks.resized.length).toBeGreaterThan(0));
  await settle();
  mocks.invoke.mockClear();
});

afterEach(() => {
  root.unmount();
  host.remove();
  usePlayerStore.getState().clearQueue();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("filling the window with the video", () => {
  it("turns on and off with Shift+F and leaves the window alone", async () => {
    await press("F", true);
    expect(shown()).toBe("window");
    await press("F", true);
    expect(shown()).toBe("page");
    expect(nativeCalls()).toEqual([]);
  });

  it("stays while the window is resized or tiled", async () => {
    await press("F", true);
    mocks.resized.forEach((resize) => resize());
    await settle();
    expect(shown()).toBe("window");
  });

  it("still leaves the layout when the system ends a real fullscreen", async () => {
    await press("f");
    expect(shown()).toBe("screen");
    mocks.resized.forEach((resize) => resize());
    await settle();
    expect(shown()).toBe("page");
  });

  it("goes back to the page with Escape", async () => {
    await press("F", true);
    await press("Escape");
    expect(shown()).toBe("page");
    expect(nativeCalls()).toEqual([]);
  });

  it("goes on to fullscreen with F, and back to the page from there", async () => {
    await press("F", true);
    await press("f");
    expect(shown()).toBe("screen");
    expect(nativeCalls()).toEqual([{ fullscreen: true }]);
    await press("f");
    expect(shown()).toBe("page");
    expect(nativeCalls()).toEqual([{ fullscreen: true }, { fullscreen: false }]);
  });

  it("takes a fullscreen video back into the window with Shift+F", async () => {
    await press("f");
    await press("F", true);
    expect(shown()).toBe("window");
    expect(nativeCalls()).toEqual([{ fullscreen: true }, { fullscreen: false }]);
  });

  it.each([
    ["the player closes", () => root.unmount()],
    ["the video moves to the mini player", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "i", bubbles: true }))],
  ])("leaves a window the user made fullscreen alone when %s", async (_, leave) => {
    mocks.windowFullscreen = true;
    mocks.resized.forEach((resize) => resize());
    await press("F", true);
    expect(shown()).toBe("window");
    leave();
    await settle();
    expect(shown()).toBe("page");
    expect(nativeCalls()).toEqual([]);
  });

  it("ends when the video moves to the mini player", async () => {
    await press("F", true);
    usePlayerStore.getState().enterVideoPip("manual");
    expect(shown()).toBe("page");
    usePlayerStore.getState().setIsVideoFullscreen(true);
    expect(shown()).toBe("screen");
  });
});

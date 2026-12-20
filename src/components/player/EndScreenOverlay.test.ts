// @vitest-environment jsdom
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mediaTime = 0;
vi.mock("../../lib/useMediaTime", () => ({ useMediaTime: () => mediaTime }));
vi.mock("../../lib/useElementSize", () => ({ useElementSize: () => ({ width: 1280, height: 720 }) }));
const { EndScreenOverlay } = await import("./EndScreenOverlay");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { usePlayerStore } = await import("../../store/usePlayerStore");
const { SETTINGS } = await import("../../lib/settings/schema");
const { useUiStore } = await import("../../store/useUiStore");
import type { EndScreen, EndScreenElement } from "../../types/video";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const element = (overrides: Partial<EndScreenElement>): EndScreenElement => ({
  style: "video",
  left: 0.5,
  top: 0.25,
  width: 0.25,
  aspectRatio: 16 / 9,
  startMs: 10_000,
  endMs: 30_000,
  title: "Next video",
  metadata: "1M views",
  lengthText: "12:34",
  isSubscribe: false,
  target: { kind: "video", videoId: "FKPw0JcmFrE", startSeconds: null },
  ...overrides,
});
const END_SCREEN: EndScreen = {
  elements: [
    element({}),
    element({ style: "website", title: "Our store", metadata: null, left: 0.1, target: { kind: "url", url: "https://example.com" } }),
  ],
};

let host: HTMLDivElement;
let root: Root;

function render() {
  const video = document.createElement("video");
  Object.defineProperty(video, "videoWidth", { value: 1920 });
  Object.defineProperty(video, "videoHeight", { value: 1080 });
  const videoRef = { current: video };
  const frameRef = createRef<HTMLDivElement>();
  act(() => {
    root.render(createElement(MemoryRouter, null, createElement(EndScreenOverlay, { endScreen: END_SCREEN, videoRef, frameRef, fit: "fit" })));
  });
}

const cards = () => [...host.querySelectorAll<HTMLButtonElement>("button[aria-label]:not([aria-haspopup])")];
const arrow = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
const buttonNamed = (text: string) => [...host.querySelectorAll("button")].find((button) => button.textContent?.includes(text));

describe("EndScreenOverlay", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    usePlayerStore.setState({ currentVideo: { id: "own", title: "Own", channelId: "UCown", channelName: "Own channel" } as never });
    useAppSettingsStore.setState({ values: { [SETTINGS.END_SCREEN_HIDDEN_CHANNELS]: "[]" } });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useAppSettingsStore.setState({ values: {} });
  });

  it("draws nothing before the cards' time", () => {
    mediaTime = 5;
    render();
    expect(host.innerHTML).toBe("");
  });

  it("places each card on the picture by its fractions", () => {
    mediaTime = 15;
    render();
    expect(cards().map((card) => card.getAttribute("aria-label")?.replace(/[\u2068\u2069]/g, ""))).toEqual([
      "Next video • 1M views",
      "Our store",
    ]);
    const first = cards()[0]!;
    expect(first.style.left).toBe("640px");
    expect(first.style.top).toBe("180px");
    expect(first.style.width).toBe("320px");
    expect(first.style.height).toBe("180px");
  });

  it("hides the cards for this video with Hide and brings them back with Show", () => {
    mediaTime = 15;
    render();
    act(() => buttonNamed("Hide")!.click());
    expect(cards()).toHaveLength(0);
    expect(buttonNamed("Show")).toBeDefined();
    act(() => buttonNamed("Show")!.click());
    expect(cards()).toHaveLength(2);
    expect(buttonNamed("Hide")).toBeDefined();
  });

  it("saves the channel from the arrow's menu and undoes it from the toast", async () => {
    mediaTime = 15;
    render();
    act(() => arrow()!.click());
    const always = buttonNamed("Own channel");
    expect(always).toBeDefined();
    await act(async () => always!.click());
    expect(useAppSettingsStore.getState().values[SETTINGS.END_SCREEN_HIDDEN_CHANNELS]).toBe('["UCown"]');
    const undo = await vi.waitFor(() => {
      const action = useUiStore.getState().toast?.actions.find((item) => item.label === "Undo");
      expect(action).toBeDefined();
      return action!;
    });
    await act(async () => undo.onSelect!());
    expect(useAppSettingsStore.getState().values[SETTINGS.END_SCREEN_HIDDEN_CHANNELS]).toBe("[]");
  });

  it("opens the channel menu on a right-click of the pill", () => {
    mediaTime = 15;
    render();
    act(() => {
      buttonNamed("Hide")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    expect(arrow()!.getAttribute("aria-expanded")).toBe("true");
    expect(buttonNamed("Own channel")).toBeDefined();
  });

  it("has no arrow when the channel is unknown", () => {
    usePlayerStore.setState({ currentVideo: { id: "own", title: "Own" } as never });
    mediaTime = 15;
    render();
    expect(arrow()).toBeNull();
    expect(buttonNamed("Hide")).toBeDefined();
  });
});

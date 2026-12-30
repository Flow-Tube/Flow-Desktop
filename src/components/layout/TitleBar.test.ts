// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/platform", async (original) => ({ ...(await original<object>()), IS_MACOS_RUNTIME: false }));
vi.mock("../../lib/useWindowControls", () => ({ useWindowControls: () => ({ isMaximized: false, isFullscreen: false }) }));
vi.mock("../../lib/useResolvedWindowTitle", () => ({ useResolvedWindowTitle: () => ({ text: "Flow", section: false }) }));
vi.mock("./WindowButtons", () => ({ WindowButtons: () => createElement("button", { title: "Close window" }) }));

const { TitleBar } = await import("./TitleBar");
const { usePlayerStore } = await import("../../store/usePlayerStore");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { SETTINGS } = await import("../../lib/settings/schema");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const layers = () => [...host.querySelectorAll<HTMLElement>(".fixed")].map((each) => each.className);
const strip = () => host.querySelector<HTMLElement>(".h-1");

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  // The buttons live in the top bar, so the window has no title bar until a video covers them.
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.WINDOW_BUTTONS]: "topbar" } }));
  usePlayerStore.getState().setIsVideoFullscreen(false);
  act(() => root.render(createElement(MemoryRouter, null, createElement(TitleBar, { shown: false }))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  usePlayerStore.getState().setIsVideoFullscreen(false);
});

describe("the title bar over a video that fills the window", () => {
  it("slides in at the top edge, and lifts the resize edges over the video", () => {
    expect(strip()).toBeNull();
    act(() => usePlayerStore.getState().setVideoFillsWindow(true));
    expect(layers().every((name) => /z-\[3[12]0\]/.test(name))).toBe(true);
    act(() => void strip()!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    expect(host.querySelector("[data-tauri-drag-region]")).not.toBeNull();
    expect(host.querySelector('button[title="Close window"]')).not.toBeNull();
    act(() => usePlayerStore.getState().setVideoFillsWindow(false));
    expect(host.querySelector("[data-tauri-drag-region]")).toBeNull();
  });

  it("adds nothing over a video in real fullscreen", () => {
    act(() => usePlayerStore.getState().setIsVideoFullscreen(true));
    expect(strip()).toBeNull();
  });
});

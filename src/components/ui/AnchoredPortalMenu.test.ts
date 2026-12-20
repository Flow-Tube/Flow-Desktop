// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnchoredPortalMenu } from "./AnchoredPortalMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let height = 0;
let resized: (() => void) | null = null;
const host = document.createElement("div");
let root: Root;

class FakeResizeObserver {
  constructor(callback: () => void) {
    resized = callback;
  }
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: 200, height, top: 0, left: 0, right: 200, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
  );
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resized = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const menu = () => document.body.querySelector<HTMLElement>(".animate-menu-in")!;

describe("AnchoredPortalMenu", () => {
  it("keeps a menu that opened above its button pinned there while it grows", () => {
    height = 120;
    const anchor = { top: 760, right: 1000, flipBottom: 700 };
    act(() => root.render(createElement(AnchoredPortalMenu, { anchor, onClose: () => {}, children: "items" })));

    expect(menu().style.bottom).toBe("100px");
    expect(menu().style.top).toBe("");

    // The menu measured while it scaled in, or its content arrived late: it grows upward, never over the button.
    height = 300;
    act(() => resized?.());
    expect(menu().style.bottom).toBe("100px");
    expect(menu().style.top).toBe("");
  });

  it("opens below its button when it fits", () => {
    height = 120;
    const anchor = { top: 200, left: 40, flipBottom: 160 };
    act(() => root.render(createElement(AnchoredPortalMenu, { anchor, onClose: () => {}, children: "items" })));

    expect(menu().style.top).toBe("200px");
    expect(menu().style.bottom).toBe("");
  });
});

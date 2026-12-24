import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn((..._args: unknown[]) => Promise.resolve(null));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock("../../lib/useSearchSuggestions", () => ({
  useSearchSuggestions: () => ({
    suggestions: [
      { text: "real madrid highlights", entity: null },
      { text: "real madrid vs barcelona", entity: null },
    ],
    musicItems: [],
  }),
  warmSuggestionsOnFocus: () => {},
}));

vi.mock("../../lib/titles/useTitleSearch", () => ({
  useTitleSuggestions: () => ({ titles: [], people: [] }),
}));

import { __setNativeGlassForTests, NATIVE_KEYBOARD_HEIGHT_VAR } from "../../lib/nativeGlass";
import { NativeGlassSearchSuggestions } from "./NativeGlassSearchSuggestions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function renderSuggestions(query = "real madr") {
  act(() => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        createElement(NativeGlassSearchSuggestions, {
          query,
          onFill: () => {},
          onClose: () => {},
        }),
      ),
    );
  });
}

function touchEvent(type: string, clientY: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", {
    value: [{ clientY }],
  });
  return event;
}

describe("NativeGlassSearchSuggestions", () => {
  beforeEach(() => {
    invokeMock.mockClear();
    __setNativeGlassForTests(true);
    document.documentElement.style.setProperty(NATIVE_KEYBOARD_HEIGHT_VAR, "336px");
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    __setNativeGlassForTests(null);
    document.documentElement.style.removeProperty(NATIVE_KEYBOARD_HEIGHT_VAR);
  });

  it("bounds the suggestions panel inside the keyboard-safe flex overlay", () => {
    renderSuggestions();
    const overlay = document.body.querySelector<HTMLElement>("[data-flow-search-overlay='true']");
    const suggestionsHost = document.body.querySelector<HTMLElement>("[data-flow-search-suggestions-host='true']");
    const panel = document.getElementById("search-suggestions");

    expect(overlay).not.toBeNull();
    expect(overlay?.className).toContain("flex-col");
    expect(overlay?.className).toContain("--ios-keyboard-height");

    expect(suggestionsHost).not.toBeNull();
    expect(suggestionsHost?.className).toContain("[&>#search-suggestions]:static");
    expect(suggestionsHost?.className).toContain("[&>#search-suggestions]:max-h-full");
    expect(suggestionsHost?.className).toContain("pointer-events-none");
    expect(suggestionsHost?.className).toContain("[&>#search-suggestions]:pointer-events-auto");

    expect(panel).not.toBeNull();
    expect(suggestionsHost?.contains(panel)).toBe(true);
  });

  it("dismisses the native keyboard on vertical scroll drag, not on a tap", () => {
    renderSuggestions();
    const suggestionsHost = document.body.querySelector<HTMLElement>("[data-flow-search-suggestions-host='true']")!;

    // Small movement (< 12px) should behave like a tap and keep the keyboard open.
    act(() => {
      suggestionsHost.dispatchEvent(touchEvent("touchstart", 300));
      suggestionsHost.dispatchEvent(touchEvent("touchmove", 295));
      suggestionsHost.dispatchEvent(new Event("touchend", { bubbles: true }));
    });
    expect(invokeMock).not.toHaveBeenCalledWith("ios_glass_dismiss_keyboard");

    // Dragging vertically past the threshold dismisses the keyboard.
    act(() => {
      suggestionsHost.dispatchEvent(touchEvent("touchstart", 300));
      suggestionsHost.dispatchEvent(touchEvent("touchmove", 260));
      suggestionsHost.dispatchEvent(new Event("touchend", { bubbles: true }));
    });
    expect(invokeMock).toHaveBeenCalledWith("ios_glass_dismiss_keyboard");
    expect(invokeMock).toHaveBeenCalledTimes(1);

    // Once the keyboard has hidden, another scroll does not fire redundant IPC.
    invokeMock.mockClear();
    document.documentElement.style.removeProperty(NATIVE_KEYBOARD_HEIGHT_VAR);
    act(() => {
      window.dispatchEvent(new CustomEvent("flow-ios-keyboard", { detail: { height: 0, duration: 0.25 } }));
      suggestionsHost.dispatchEvent(touchEvent("touchstart", 300));
      suggestionsHost.dispatchEvent(touchEvent("touchmove", 240));
      suggestionsHost.dispatchEvent(new Event("touchend", { bubbles: true }));
    });
    expect(invokeMock).not.toHaveBeenCalled();

    // When the keyboard opens again, scrolling dismisses it once more.
    act(() => {
      document.documentElement.style.setProperty(NATIVE_KEYBOARD_HEIGHT_VAR, "336px");
      window.dispatchEvent(new CustomEvent("flow-ios-keyboard", { detail: { height: 336, duration: 0.25 } }));
      suggestionsHost.dispatchEvent(touchEvent("touchstart", 300));
      suggestionsHost.dispatchEvent(touchEvent("touchmove", 240));
    });
    expect(invokeMock).toHaveBeenCalledWith("ios_glass_dismiss_keyboard");
  });

  it("clamps and re-syncs the scroll position when the keyboard hides and all rows fit", () => {
    vi.useFakeTimers();
    try {
      renderSuggestions();
      const panel = document.getElementById("search-suggestions")!;
      Object.defineProperty(panel, "scrollHeight", { configurable: true, value: 620 });
      Object.defineProperty(panel, "clientHeight", { configurable: true, value: 620 });
      panel.scrollTop = 140;

      act(() => {
        document.documentElement.style.removeProperty(NATIVE_KEYBOARD_HEIGHT_VAR);
        window.dispatchEvent(new CustomEvent("flow-ios-keyboard", { detail: { height: 0, duration: 0.25 } }));
        vi.advanceTimersByTime(350);
      });

      expect(panel.scrollTop).toBe(0);
      expect(panel.style.overflowY).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { applyScrollbars, useScrollbars } from "./scrollbars";
import { SETTINGS } from "./settings/schema";

describe("applyScrollbars", () => {
  afterEach(() => {
    applyScrollbars(document.documentElement, false);
    document.body.innerHTML = "";
  });

  it("marks the page while the setting is on and clears it when off", () => {
    const root = document.documentElement;
    applyScrollbars(root, true);
    expect(root.dataset.scrollbars).toBe("shown");
    applyScrollbars(root, false);
    expect(root.hasAttribute("data-scrollbars")).toBe(false);
  });

  it("marks a wide bar only while bars show", () => {
    const root = document.documentElement;
    applyScrollbars(root, true, "wide");
    expect(root.dataset.scrollbarSize).toBe("wide");
    applyScrollbars(root, true, "thin");
    expect(root.hasAttribute("data-scrollbar-size")).toBe(false);
    applyScrollbars(root, false, "wide");
    expect(root.hasAttribute("data-scrollbar-size")).toBe(false);
  });

  it("rebuilds scrollers when only the size changes, and not when nothing changes", () => {
    applyScrollbars(document.documentElement, true, "thin");
    const look = vi.spyOn(window, "getComputedStyle");
    applyScrollbars(document.documentElement, true, "thin");
    expect(look).not.toHaveBeenCalled();
    applyScrollbars(document.documentElement, true, "wide");
    expect(look).toHaveBeenCalled();
    look.mockRestore();
  });

  it("rebuilds scrollers without losing their own overflow or position", () => {
    const list = document.createElement("div");
    list.style.overflowY = "auto";
    document.body.append(list);
    list.scrollTop = 0;
    applyScrollbars(document.documentElement, true);
    expect(list.style.overflowY).toBe("auto");
    expect(list.scrollTop).toBe(0);
  });
});

describe("useScrollbars", () => {
  const Probe = () => {
    useScrollbars();
    return null;
  };
  let root: Root;
  let container: HTMLElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    applyScrollbars(document.documentElement, false);
    useAppSettingsStore.setState({ loaded: false });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    useAppSettingsStore.setState({ loaded: false });
    applyScrollbars(document.documentElement, false);
  });

  const load = (values: Record<string, string>) =>
    act(async () => useAppSettingsStore.getState().hydrateSettings(values));

  it("shows bars once settings load, when the setting was never changed (#1073)", async () => {
    await act(async () => root.render(createElement(Probe)));
    expect(document.documentElement.hasAttribute("data-scrollbars")).toBe(false);
    await load({});
    expect(document.documentElement.dataset.scrollbars).toBe("shown");
    expect(document.documentElement.hasAttribute("data-scrollbar-size")).toBe(false);
  });

  it("never shows them to someone who turned them off, not even before the load", async () => {
    const marks: (string | undefined)[] = [];
    const watch = new MutationObserver(() => marks.push(document.documentElement.dataset.scrollbars));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-scrollbars"] });
    await act(async () => root.render(createElement(Probe)));
    await load({ [SETTINGS.SHOW_SCROLLBARS]: "false" });
    watch.disconnect();
    expect(marks).toEqual([]);
    expect(document.documentElement.hasAttribute("data-scrollbars")).toBe(false);
  });
});

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const takePageSnapshot = vi.hoisted(() => vi.fn(async (): Promise<Blob | null> => null));
vi.mock("../../lib/api/pageSnapshot", () => ({ takePageSnapshot }));

import { SidebarTabs } from "./SidebarTabs";
import { TopTabs } from "./TopTabs";
import { useShownTabLayout } from "../../lib/tabs/tabLayout";
import { SETTINGS } from "../../lib/settings/schema";
import { createEntry } from "../../lib/tabs/tabHistory";
import { HOVER_DELAY_MS } from "../../lib/tabs/useHoveredTab";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTLE_MS } from "../../lib/tabs/useTabSnapshots";
import { useTabSnapshotStore } from "../../store/useTabSnapshotStore";
import { useTabsStore } from "../../store/useTabsStore";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const initialTabs = useTabsStore.getState();
const initialSettings = useAppSettingsStore.getState().values;

/** Both places tabs can show, chosen as PageWrapper does. */
function Places() {
  const bar = useShownTabLayout() === "horizontal";
  return createElement(
    Fragment,
    null,
    bar && createElement("div", { id: "bar" }, createElement(TopTabs)),
    createElement("div", { id: "rail" }, createElement(SidebarTabs, { collapsed: false })),
  );
}

const tab = (id: string, path: string, stackId?: string) => ({ id, entries: [createEntry(path)], index: 0, ...(stackId ? { stackId } : {}) });

function show(layout: string, count = 2) {
  const tabs = [tab("a", "/history"), tab("b", "/library", "S"), tab("c", "/feed", "S")].slice(0, count);
  act(() => {
    useAppSettingsStore.setState({ values: { ...initialSettings, [SETTINGS.TAB_LAYOUT]: layout } });
    useTabsStore.setState({ tabs, activeId: "a", stacks: count > 2 ? [{ id: "S", name: "Work", color: "blue", collapsed: false }] : [] });
    root.render(createElement(MemoryRouter, null, createElement(Places)));
  });
}
const rows = (place: string) => Array.from(host.querySelectorAll(`#${place} [data-tab-row]`)).map((row) => row.getAttribute("data-tab-row"));
const barHeight = () => document.documentElement.style.getPropertyValue("--app-tabbar-height");

describe("where open tabs show", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useTabsStore.setState(initialTabs, true);
    useAppSettingsStore.setState({ values: initialSettings });
  });

  it("is the side rail by default", () => {
    show("vertical");
    expect(rows("rail")).toEqual(["tab:a", "tab:b"]);
    expect(host.querySelector("#bar")).toBeNull();
    expect(barHeight()).toBe("");
  });

  it("is only the bar in Horizontal, stacks included", () => {
    show("horizontal", 3);
    expect(rows("bar")).toEqual(["tab:a", "stack:S", "tab:b", "tab:c"]);
    expect(rows("rail")).toEqual([]);
    expect(barHeight()).toBe("2.5rem");
  });

  describe("pointing at a tab in the bar", () => {
    const card = () => document.querySelector('[role="tooltip"]');
    const point = (id: string, type = "pointerover") =>
      act(() => {
        host.querySelector(`[data-tab-row="tab:${id}"] button`)!.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      });
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    beforeEach(() => {
      vi.useFakeTimers();
      show("horizontal");
      act(() => useTabsStore.setState((s) => ({ titles: { b: { key: s.tabs[1]!.entries[0]!.key, text: "A long title" } } })));
    });
    afterEach(() => vi.useRealTimers());

    it("shows its full title after a moment, and the next tab's at once", () => {
      point("b");
      expect(card()).toBeNull();
      wait(HOVER_DELAY_MS);
      expect(card()?.textContent).toContain("A long title");
      point("a");
      expect(card()).not.toBeNull();
      expect(card()?.textContent).not.toContain("A long title");
      act(() => void host.querySelector("#bar section")!.dispatchEvent(new MouseEvent("pointerleave")));
      expect(card()).toBeNull();
    });

    it("goes away on a press and stays away on that tab", () => {
      point("b");
      wait(HOVER_DELAY_MS);
      point("b", "pointerdown");
      point("b");
      wait(HOVER_DELAY_MS);
      expect(card()).toBeNull();
    });

    it("shows the page as it looked when it was left, and drops it with the tab", async () => {
      URL.createObjectURL = vi.fn(() => "blob:page");
      URL.revokeObjectURL = vi.fn();
      takePageSnapshot.mockResolvedValue(new Blob(["jpeg"]));
      const main = document.createElement("main");
      document.body.append(main);
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS));
      main.remove();
      point("a");
      wait(HOVER_DELAY_MS);
      expect(card()?.querySelector("img")?.src).toBe("blob:page");
      point("b");
      expect(card()?.querySelector("img")).toBeNull();
      act(() => useTabsStore.setState((s) => ({ tabs: s.tabs.slice(1), activeId: "b" })));
      expect(useTabSnapshotStore.getState().pages).toEqual({});
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:page");
    });

    it("shows a video's thumbnail until its page has been seen", () => {
      act(() => useTabsStore.setState({ tabs: [tab("a", "/history"), tab("b", "/watch/dQw4w9WgXcQ")] }));
      point("b");
      wait(HOVER_DELAY_MS);
      expect(card()?.querySelector("img")?.src).toContain("dQw4w9WgXcQ");
    });
  });

  it("is nowhere with a single tab, and the bar gives its room back", () => {
    show("horizontal");
    show("horizontal", 1);
    expect(rows("bar")).toEqual([]);
    expect(rows("rail")).toEqual([]);
    expect(barHeight()).toBe("");
  });

  it("switches, folds a stack and closes a tab from the bar", () => {
    show("horizontal", 3);
    const click = (selector: string) => act(() => host.querySelector<HTMLElement>(selector)!.click());
    click('[data-tab-row="tab:b"] button');
    expect(useTabsStore.getState().activeId).toBe("b");
    click('[data-tab-row="stack:S"] button');
    expect(rows("bar")).toEqual(["tab:a", "stack:S"]);
    click(`[data-tab-row="tab:a"] button[aria-label="${getString("tabs_close")}"]`);
    expect(useTabsStore.getState().tabs.map((item) => item.id)).toEqual(["b", "c"]);
  });
});

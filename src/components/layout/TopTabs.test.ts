import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SidebarTabs } from "./SidebarTabs";
import { TopTabs } from "./TopTabs";
import { useShownTabLayout } from "../../lib/tabs/tabLayout";
import { SETTINGS } from "../../lib/settings/schema";
import { createEntry } from "../../lib/tabs/tabHistory";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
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

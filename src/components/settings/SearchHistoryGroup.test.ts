import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recapQueriesCleared = vi.hoisted(() => vi.fn());
vi.mock("../../lib/recap/recapQueue", () => ({ recapQueriesCleared, recapSearch: vi.fn() }));
vi.mock("../../lib/usePreference", async () => {
  const { useState } = await import("react");
  const pref = <T,>(_key: string, fallback: T) => useState(fallback);
  return { useBoolPref: pref, useNumberPref: pref, usePreference: pref };
});

import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SearchHistoryGroup } from "./SearchHistoryGroup";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SearchHistoryGroup", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    recapQueriesCleared.mockClear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    useAppSettingsStore.setState({ values: {} });
    host.remove();
  });

  const switchFor = (key: "settings_pause_watch_history" | "settings_pause_search_history" | "settings_pause_search_suggestions") => {
    const label = getString(key);
    const row = [...host.querySelectorAll<HTMLElement>("*")].filter((element) => element.textContent?.includes(label) && element.querySelector("button, [role='switch'], input")).pop()!;
    return row.querySelector<HTMLElement>("button, [role='switch'], input")!;
  };
  const isOn = (toggle: HTMLElement) => toggle.getAttribute("aria-checked") === "true";

  it("starts with all three pause switches off", async () => {
    await act(async () => root.render(createElement(SearchHistoryGroup)));
    expect(isOn(switchFor("settings_pause_watch_history"))).toBe(false);
    expect(isOn(switchFor("settings_pause_search_history"))).toBe(false);
    expect(isOn(switchFor("settings_pause_search_suggestions"))).toBe(false);
  });

  it("offers only enabled tabs, even while search history is paused", async () => {
    useAppSettingsStore.setState({ values: {
      [SETTINGS.SHORTS_CONTENT_ENABLED]: "false",
      [SETTINGS.MUSIC_CONTENT_ENABLED]: "false",
    } });
    await act(async () => root.render(createElement(SearchHistoryGroup)));
    await act(async () => switchFor("settings_pause_search_history").click());
    const select = host.querySelector<HTMLButtonElement>(`[data-setting-title="${getString("settings_default_search_tab")}"] button`)!;
    expect(select.textContent).toBe(getString("search_cat_all"));
    await act(async () => select.click());
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((option) => option.textContent)).not.toContain(getString("search_cat_shorts"));
    expect(options.map((option) => option.textContent)).not.toContain(getString("search_cat_songs"));
    await act(async () => options.find((option) => option.textContent === getString("search_cat_videos"))!.click());
    expect(select.textContent).toBe(getString("search_cat_videos"));
  });

  it("forgets the recap's stored searches when search history is paused", async () => {
    await act(async () => root.render(createElement(SearchHistoryGroup)));
    const toggle = switchFor("settings_pause_search_history");

    await act(async () => toggle.click());
    expect(isOn(switchFor("settings_pause_search_history"))).toBe(true);
    expect(recapQueriesCleared).toHaveBeenCalledTimes(1);
    await act(async () => toggle.click());
    expect(recapQueriesCleared).toHaveBeenCalledTimes(1);
  });
});

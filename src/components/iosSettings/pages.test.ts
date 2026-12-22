import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

// Every backend read stays pending, as before it answers in the app.
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => new Promise(() => {})),
  isTauri: () => false,
  convertFileSrc: (src: string) => src,
  Channel: class {
    onmessage = null;
  },
  Resource: class {},
  PluginListener: class {},
  transformCallback: () => 0,
  addPluginListener: vi.fn(),
}));

import { getString, type StringKey } from "../../lib/i18n/index";
import { availableSettings } from "../../lib/settings/settingsIndex";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useSettingsSearchStore } from "../../store/useSettingsSearchStore";
import { IosSettings } from "./IosSettings";
import { IOS_PAGES, NOT_ON_IOS, type IosPageId } from "./pages";
import { IOS_SETTINGS, iosEntries, iosRevealChain, isLink, pageOfRow, pagePath } from "./search";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

/** Rows a fresh test page can't show: they wait on the backend, or on something to list. */
const NOT_ON_A_FRESH_PAGE = new Set<string>([
  "settings_backup_last_run",
  "settings_end_screens_hidden",
]);

const PAGE_IDS = Object.keys(IOS_PAGES) as IosPageId[];

async function open(id: IosPageId) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const entry = { pathname: "/settings", state: { page: id } };
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [entry] }, createElement(IosSettings))));
  return {
    host,
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** The keys of the places that hold a row, and any that hold more than one. */
function filledIn(host: HTMLElement) {
  const places = Array.from(host.querySelectorAll<HTMLElement>("[data-setting-slot]"));
  return {
    shown: places.filter((place) => place.childElementCount > 0).map((place) => place.dataset.settingSlot!),
    crowded: places.filter((place) => place.childElementCount > 1).map((place) => place.dataset.settingSlot!),
  };
}

describe("the iOS settings pages", () => {
  it("have a place for every row upstream shows, or a reason to leave it out", () => {
    const homeless = availableSettings({ portable: false })
      .filter((entry) => !NOT_ON_IOS.has(entry.title) && !pageOfRow(entry.title))
      .map((entry) => `${entry.category}: ${entry.title}`);
    expect(homeless).toEqual([]);
  });

  it("never list a row twice, nor one that is left out", () => {
    const listed = PAGE_IDS.flatMap((id) => (IOS_PAGES[id].cards ?? []).flatMap((card) => card.rows ?? [])).filter(
      (row): row is StringKey => !isLink(row),
    );
    expect(listed.filter((row, index) => listed.indexOf(row) !== index)).toEqual([]);
    expect(listed.filter((row) => NOT_ON_IOS.has(row))).toEqual([]);
  });

  it("draw every row they list, each in its own place", async () => {
    useAppSettingsStore.setState({ loaded: true });
    const missing: string[] = [];
    for (const id of PAGE_IDS) {
      const page = await open(id);
      const { shown, crowded } = filledIn(page.host);
      page.close();
      expect(crowded, id).toEqual([]);
      const listed = (IOS_PAGES[id].cards ?? []).flatMap((card) => card.rows ?? []);
      for (const row of listed) {
        if (isLink(row) || shown.includes(row) || NOT_ON_A_FRESH_PAGE.has(row)) continue;
        const entry = [...availableSettings({ portable: false }), ...IOS_SETTINGS].find((item) => item.title === row);
        // A row under a switch that is off waits for it; anything else should be there.
        if (!entry || (entry.under && iosRevealChain(entry).length > 1)) continue;
        missing.push(`${id}: ${row}`);
      }
    }
    expect(missing).toEqual([]);
  }, 60_000);

  it("reach every page from the home page", () => {
    const linked = new Set<IosPageId>(["home", "taste"]);
    for (const id of PAGE_IDS) {
      for (const row of (IOS_PAGES[id].cards ?? []).flatMap((card) => card.rows ?? [])) {
        if (isLink(row) && "page" in row.link) {
          linked.add(row.link.page);
          expect(IOS_PAGES[row.link.page].parent ?? "home", row.link.page).toBe(id);
        }
      }
    }
    expect(PAGE_IDS.filter((id) => !linked.has(id))).toEqual([]);
  });

  it("find our own rows and upstream's in one search, each with its page", async () => {
    expect(iosEntries().every((entry) => pageOfRow(entry.title) !== null)).toBe(true);
    expect(pagePath("theme").map((title) => getString(title))).toEqual(["Appearance", "Theme"]);
    expect(pageOfRow("settings_app_icon")).toBe("appicon");
    expect(pageOfRow("ios_discovery_appetite")).toBe("taste");
    expect(pageOfRow("ios_loading_animation")).toBe("appearance");
    expect(pageOfRow("ios_scrolling_text")).toBe("appearance");
    expect(pageOfRow("ios_translate_with")).toBe("language");
    expect(pageOfRow("ios_translate_to")).toBe("language");

    const page = await open("home");
    act(() => useSettingsSearchStore.getState().setQuery("face id"));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(page.host.textContent).toContain(getString("ios_app_lock_summary"));
    page.close();
  });
});

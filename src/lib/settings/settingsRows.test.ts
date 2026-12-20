import { act, createElement, type ComponentType } from "react";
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

import { getString } from "../i18n/index";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useSettingsSearchStore } from "../../store/useSettingsSearchStore";
import { availableSettings, revealChain, type SettingEntry, type SettingsCategory } from "./settingsIndex";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Rows search can't reach with default settings in a test: they wait on the backend, or show only
 * once there is something to list. Search still opens their page.
 */
const NOT_ON_A_FRESH_PAGE = new Set([
  // Shown once the backend answers.
  "profiles_ask_whos_watching",
  "scrobbling_import",
  "settings_auto_update",
  "settings_check_for_updates",
  // Shown once there is something to list.
  "theme_custom",
  "settings_end_screens_hidden",
  "taste_current_interests",
  "taste_remembered_title",
  "taste_hidden_channels",
  "taste_current_blocked",
]);

const tabs = import.meta.glob("../../components/settings/tabs/*Tab.tsx");

/** The rows `category`'s page shows; given `opening`, as when search opens that result. */
async function rowsOn(category: SettingsCategory, opening: SettingEntry["title"] | null = null): Promise<Set<string>> {
  useSettingsSearchStore.getState().setOpening(opening);
  const name = category === "extensions" ? "ExtensionsPage" : `${category[0]!.toUpperCase()}${category.slice(1)}Tab`;
  const load = category === "extensions" ? () => import("../../pages/ExtensionsPage") : tabs[`../../components/settings/tabs/${name}.tsx`]!;
  const page = ((await load()) as Record<string, ComponentType>)[name]!;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(page))));
  const shown = new Set(Array.from(host.querySelectorAll<HTMLElement>("[data-setting-title]"), (row) => row.dataset.settingTitle!));
  act(() => root.unmount());
  host.remove();
  return shown;
}

describe("settings search", () => {
  it("reaches every row with default settings, or the switch that reveals it (#1083)", async () => {
    useAppSettingsStore.setState({ loaded: true });
    const entries = availableSettings({ portable: false });
    const pages = new Map<SettingsCategory, Set<string>>();
    for (const category of new Set(entries.map((entry) => entry.category))) pages.set(category, await rowsOn(category));

    const reached = async (entry: SettingEntry) =>
      revealChain(entry).some((step) => pages.get(step.category)!.has(getString(step.title))) ||
      // A page with several views opens on the one holding the result.
      (await rowsOn(entry.category, entry.title)).has(getString(entry.title));
    const unreachable: string[] = [];
    for (const entry of entries) {
      if (!NOT_ON_A_FRESH_PAGE.has(entry.title) && !(await reached(entry))) unreachable.push(`${entry.category}: ${entry.title}`);
    }
    useSettingsSearchStore.getState().setOpening(null);
    expect(unreachable).toEqual([]);
  }, 30_000);

  it("keeps rows that can't appear on this computer out", () => {
    const titles = availableSettings({ portable: false }).map((entry) => entry.title);
    expect(titles).not.toContain("settings_portable_folder");
    expect(availableSettings({ portable: true }).map((entry) => entry.title)).toContain("settings_portable_folder");
  });
});

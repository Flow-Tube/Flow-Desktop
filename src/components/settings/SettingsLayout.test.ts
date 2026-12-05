import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SettingsLayout, type SettingsTab } from "./SettingsLayout";
import { useSettingsSearchStore } from "../../store/useSettingsSearchStore";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const renderSettingsLayout = () => {
  root.render(
    createElement(
      MemoryRouter,
      { initialEntries: ["/settings"] },
      createElement(SettingsLayout, {
        children: (tab: SettingsTab) => createElement("div", null, `Tab: ${tab}`),
      }),
    ),
  );
};

describe("SettingsLayout", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    useSettingsSearchStore.getState().clearQuery();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    useSettingsSearchStore.getState().clearQuery();
  });

  it("does not render duplicate search input in the sidebar navigation", () => {
    act(() => {
      renderSettingsLayout();
    });

    const nav = host.querySelector("nav");
    expect(nav).not.toBeNull();
    // Verify there is no input element inside nav
    expect(nav?.querySelector("input")).toBeNull();
    // Default child content renders
    expect(host.textContent).toContain("Tab: appearance");
  });

  it("renders search results when query is present in useSettingsSearchStore", async () => {
    act(() => {
      renderSettingsLayout();
    });

    act(() => {
      useSettingsSearchStore.getState().setQuery("theme");
    });

    // Wait for debounce (120ms) inside act
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });

    // Results view should show matching settings (e.g. Theme variant / Appearance)
    expect(host.textContent).toContain("Theme variant");
  });

  it("opens an Extensions result on the Extensions page, naming its row", async () => {
    const ExtensionsMarker = () => {
      const state = useLocation().state as { settingTitle?: string } | null;
      return createElement("div", null, `Extensions page: ${state?.settingTitle ?? ""}`);
    };
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/settings"] },
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: "/settings",
              element: createElement(SettingsLayout, { children: (tab: SettingsTab) => createElement("div", null, `Tab: ${tab}`) }),
            }),
            createElement(Route, { path: "/sponsorblock", element: createElement(ExtensionsMarker) }),
          ),
        ),
      );
    });
    act(() => {
      useSettingsSearchStore.getState().setQuery("dearrow");
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });

    const result = Array.from(host.querySelectorAll("li button")).find((button) =>
      button.textContent?.startsWith(getString("extensions_de_arrow_thumbnails_only")),
    );
    expect(result?.textContent).toContain(getString("extensions"));
    act(() => {
      result?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(host.textContent).toBe(`Extensions page: ${getString("extensions_de_arrow_thumbnails_only")}`);
    expect(useSettingsSearchStore.getState().query).toBe("");
  });

  it("clears query when clicking a category tab", () => {
    act(() => {
      renderSettingsLayout();
    });

    act(() => {
      useSettingsSearchStore.getState().setQuery("theme");
    });
    expect(useSettingsSearchStore.getState().query).toBe("theme");

    const playerTabBtn = Array.from(host.querySelectorAll("nav button")).find((btn) =>
      btn.textContent?.includes(getString("settings_player")),
    );
    expect(playerTabBtn).not.toBeUndefined();

    act(() => {
      playerTabBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(useSettingsSearchStore.getState().query).toBe("");
    expect(host.textContent).toContain("Tab: player");
  });

  it("clears search query on unmount", () => {
    act(() => {
      renderSettingsLayout();
    });

    act(() => {
      useSettingsSearchStore.getState().setQuery("font");
    });
    expect(useSettingsSearchStore.getState().query).toBe("font");

    act(() => {
      root.unmount();
    });

    expect(useSettingsSearchStore.getState().query).toBe("");
  });
});

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Topbar } from "./Topbar";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS } from "../../lib/settings/schema";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function barAt(path: string, flags: { spread: boolean; below: boolean }) {
  usePlayerStore.setState({ isAmbientSpreadShown: flags.spread, isPlayerBelowTopbar: flags.below });
  act(() => {
    root.render(createElement(MemoryRouter, { key: path, initialEntries: [path] }, createElement(Topbar)));
  });
  const header = host.querySelector("header");
  if (!header) throw new Error("no top bar");
  return header.className;
}

describe("Topbar", () => {
  beforeEach(() => {
    // A wide window: the side rail shows, so only Watch and Settings use the drawer.
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    usePlayerStore.setState({ isAmbientSpreadShown: false, isPlayerBelowTopbar: false });
  });

  it("lets the glow through while the player sits below it", () => {
    expect(barAt("/watch/abc", { spread: true, below: true })).toContain("bg-transparent");
  });

  it("turns solid at once when the video reaches it", () => {
    const className = barAt("/watch/abc", { spread: true, below: false });
    expect(className).toContain("bg-background");
    expect(className).not.toContain("transition-colors");
  });

  it("stays solid without the spread glow or off the watch page", () => {
    expect(barAt("/watch/abc", { spread: false, below: true })).toContain("bg-background");
    expect(barAt("/feed", { spread: true, below: true })).toContain("bg-background");
  });

  describe("buttons the viewer can hide (#783)", () => {
    const initial = useAppSettingsStore.getState().values;
    afterEach(() => useAppSettingsStore.setState({ values: initial }));

    const profileLabel = getString("profiles_avatar_button", "\u0000").split("\u0000")[0]!;
    const buttons = (values: Record<string, string>) => {
      useAppSettingsStore.setState({ values: { ...initial, ...values } });
      barAt("/feed", { spread: false, below: false });
      const deepFlow = [getString("deep_flow_topbar_enable"), getString("deep_flow_topbar_disable")];
      return {
        deepFlow: [...host.querySelectorAll("button")].some((button) => deepFlow.includes(button.title)),
        profile: [...host.querySelectorAll("button")].some((button) => button.getAttribute("aria-label")?.startsWith(profileLabel)),
      };
    };

    it("shows both by default", () => {
      expect(buttons({})).toEqual({ deepFlow: true, profile: true });
    });

    it("hides each with its switch", () => {
      expect(buttons({ [SETTINGS.SHOW_PROFILE_IN_TOP_BAR]: "false", [SETTINGS.SHOW_DEEP_FLOW_BUTTON]: "false" })).toEqual({
        deepFlow: false,
        profile: false,
      });
    });

    it("keeps the Deep Flow button while Deep Flow is on", () => {
      expect(buttons({ [SETTINGS.SHOW_DEEP_FLOW_BUTTON]: "false", [SETTINGS.DEEP_FLOW_ACTIVE]: "true" }).deepFlow).toBe(true);
    });
  });
});

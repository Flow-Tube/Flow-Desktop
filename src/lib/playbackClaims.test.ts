import { beforeEach, describe, expect, it } from "vitest";

import { CURRENT_WINDOW_LABEL } from "./appWindow";
import { claimPausesThisWindow } from "./playbackClaims";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

const severalWindows = (on: boolean) =>
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.PLAY_IN_SEVERAL_WINDOWS]: String(on) } }));

describe("claimPausesThisWindow", () => {
  beforeEach(() => useAppSettingsStore.getState().hydrateSettings({}));

  it("pauses this window when another one starts playing, by default", () => {
    expect(claimPausesThisWindow("flow-2")).toBe(true);
  });

  it("keeps this window playing when more than one window may play", () => {
    severalWindows(true);
    expect(claimPausesThisWindow("flow-2")).toBe(false);
    expect(claimPausesThisWindow("pip")).toBe(false);
  });

  it("pauses again once the switch is turned off", () => {
    severalWindows(true);
    severalWindows(false);
    expect(claimPausesThisWindow("flow-2")).toBe(true);
  });

  it("never pauses for this window's own claim", () => {
    expect(claimPausesThisWindow(CURRENT_WINDOW_LABEL)).toBe(false);
    severalWindows(true);
    expect(claimPausesThisWindow(CURRENT_WINDOW_LABEL)).toBe(false);
  });
});

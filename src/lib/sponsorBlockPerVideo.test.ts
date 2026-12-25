import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

import { SETTINGS } from "./settings/schema";
import { setSponsorBlockActive, sponsorBlockActsOn } from "./sponsorBlockPerVideo";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useSettingsStore } from "../store/useSettingsStore";

const startOff = (value: boolean) =>
  useAppSettingsStore.setState((state) => ({ values: { ...state.values, [SETTINGS.SPONSORBLOCK_STARTS_OFF]: String(value) } }));

describe("SponsorBlock for one video", () => {
  beforeEach(() => useSettingsStore.setState({ sponsorBlockEnabled: true }));

  it("acts on every video unless they start with skipping off", () => {
    startOff(false);
    expect(sponsorBlockActsOn("a")).toBe(true);
    startOff(true);
    expect(sponsorBlockActsOn("a")).toBe(false);
  });

  it("is turned on for one video and leaves the setting alone", () => {
    startOff(true);
    setSponsorBlockActive(true, "a");
    expect(sponsorBlockActsOn("a")).toBe(true);
    expect(sponsorBlockActsOn("b")).toBe(false);
    setSponsorBlockActive(false, "a");
    expect(sponsorBlockActsOn("a")).toBe(false);
    expect(useSettingsStore.getState().sponsorBlockEnabled).toBe(true);
  });
});

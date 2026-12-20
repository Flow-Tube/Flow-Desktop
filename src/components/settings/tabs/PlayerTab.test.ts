import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerTab } from "./PlayerTab";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const preferences = vi.hoisted(() => ({ customSpeeds: "false" }));

vi.mock("../../../lib/usePreference", () => ({
  usePreference: (_key: string, fallback = "") => [fallback, vi.fn()],
  useBoolPref: (key: string, fallback = false) =>
    [key === "custom_speeds_enabled" ? preferences.customSpeeds === "true" : fallback, vi.fn()],
  useNumberPref: (_key: string, fallback = 0) => [fallback, vi.fn()],
}));
vi.mock("../../../lib/graphicsReport", () => ({
  useCanPinWindows: () => true,
}));

describe("PlayerTab speed values setting", () => {
  let host: HTMLDivElement;
  let root: Root;

  const render = () => act(() => root.render(createElement(PlayerTab)));
  const speedValuesRow = () =>
    document.body.querySelector<HTMLElement>('[data-setting-title="Speed Values"]');
  const speedValuesInput = () =>
    speedValuesRow()?.querySelector<HTMLInputElement>("input") ?? null;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    preferences.customSpeeds = "false";
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("keeps the Speed Values row in Settings while custom presets are off", () => {
    render();

    expect(speedValuesRow()).not.toBeNull();
    expect(speedValuesInput()?.disabled).toBe(true);
  });

  it("enables the Speed Values input when custom presets are on", () => {
    preferences.customSpeeds = "true";
    render();

    expect(speedValuesInput()?.disabled).toBe(false);
  });
});
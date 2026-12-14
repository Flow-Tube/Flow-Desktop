// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SpeedButton } from "./SpeedButton";
import { SETTINGS } from "../../lib/settings/schema";
import { getSettingDefinition } from "../../lib/settings/values";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SpeedButton", () => {
  let host: HTMLDivElement;
  let root: Root;
  const onSelect = vi.fn();
  const onOpenChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root.render(createElement(SpeedButton, { rate: 1.5, options: [0.5, 1, 1.5, 2], onSelect, onOpenChange })),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const pill = () => host.querySelector<HTMLButtonElement>("button[aria-haspopup]")!;
  const items = () => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];

  it("is off on the player bar until switched on", () => {
    expect(getSettingDefinition(SETTINGS.PLAYER_BUTTON_SPEED).defaultValue).toBe("false");
  });

  it("shows the current speed and lists the speeds fastest first, with the current one ticked", () => {
    expect(pill().textContent).toBe("1.5x");
    expect(items()).toHaveLength(0);
    act(() => pill().click());
    expect(items().map((item) => item.textContent)).toEqual(["2x", "1.5x", "Normal", "0.5x"]);
    expect(items().find((item) => item.getAttribute("aria-checked") === "true")?.textContent).toBe("1.5x");
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("picks a speed and closes", () => {
    act(() => pill().click());
    act(() => items()[0]!.click());
    expect(onSelect).toHaveBeenCalledWith(2);
    expect(items()).toHaveLength(0);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("closes on Escape and on a press elsewhere", () => {
    act(() => pill().click());
    act(() => {
      items()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(items()).toHaveLength(0);

    act(() => pill().click());
    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(items()).toHaveLength(0);
  });

  it("steps one speed slower or faster, and stops at the ends", () => {
    const step = (key: "keyboard_shortcut_slower" | "keyboard_shortcut_faster") =>
      host.querySelector<HTMLButtonElement>(`button[aria-label="${getString(key)}"]`)!;
    act(() => step("keyboard_shortcut_slower").click());
    expect(onSelect).toHaveBeenLastCalledWith(1);
    act(() => step("keyboard_shortcut_faster").click());
    expect(onSelect).toHaveBeenLastCalledWith(2);

    act(() =>
      root.render(createElement(SpeedButton, { rate: 2, options: [0.5, 1, 1.5, 2], onSelect, onOpenChange })),
    );
    expect(step("keyboard_shortcut_faster").disabled).toBe(true);
    expect(step("keyboard_shortcut_slower").disabled).toBe(false);
  });
});

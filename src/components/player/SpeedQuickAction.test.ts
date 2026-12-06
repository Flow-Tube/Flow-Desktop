// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SpeedQuickAction } from "./SpeedQuickAction";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
let root: Root;

beforeEach(() => {
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("SpeedQuickAction", () => {
  it("steps down and up through speed presets and toggles the speed menu on pill click", () => {
    const onSelectPlaybackRate = vi.fn();
    const onToggleSpeedMenu = vi.fn();
    act(() =>
      root.render(
        createElement(SpeedQuickAction, {
          playbackRate: 1.5,
          speedOptions: [0.5, 1, 1.5, 2],
          menuOpen: false,
          onSelectPlaybackRate,
          onToggleSpeedMenu,
        }),
      ),
    );

    const decrease = host.querySelector(`button[title="${getString("player_speed_decrease")}"]`) as HTMLButtonElement;
    const pill = host.querySelector(`button[title="${getString("player_menu_speed")}"]`) as HTMLButtonElement;
    const increase = host.querySelector(`button[title="${getString("player_speed_increase")}"]`) as HTMLButtonElement;
    expect(decrease).toBeTruthy();
    expect(pill).toBeTruthy();
    expect(increase).toBeTruthy();
    expect(pill.textContent).toBe("1.5x");

    act(() => decrease.click());
    expect(onSelectPlaybackRate).toHaveBeenCalledWith(1);

    act(() => increase.click());
    expect(onSelectPlaybackRate).toHaveBeenCalledWith(2);

    act(() => pill.click());
    expect(onToggleSpeedMenu).toHaveBeenCalledTimes(1);
  });

  it("disables step buttons at preset boundaries", () => {
    act(() =>
      root.render(
        createElement(SpeedQuickAction, {
          playbackRate: 0.5,
          speedOptions: [0.5, 1, 2],
          menuOpen: false,
          onSelectPlaybackRate: vi.fn(),
          onToggleSpeedMenu: vi.fn(),
        }),
      ),
    );

    const decrease = host.querySelector(`button[title="${getString("player_speed_decrease")}"]`) as HTMLButtonElement;
    const increase = host.querySelector(`button[title="${getString("player_speed_increase")}"]`) as HTMLButtonElement;
    expect(decrease.disabled).toBe(true);
    expect(increase.disabled).toBe(false);
  });

  it("opens speed presets on hover over the speed pill (including custom speeds) and selects immediately on click", () => {
    const onSelectPlaybackRate = vi.fn();
    act(() =>
      root.render(
        createElement(SpeedQuickAction, {
          playbackRate: 1,
          speedOptions: [0.75, 1, 1.35, 2.25],
          menuOpen: false,
          onSelectPlaybackRate,
          onToggleSpeedMenu: vi.fn(),
        }),
      ),
    );

    const pill = host.querySelector(`button[title="${getString("player_menu_speed")}"]`) as HTMLButtonElement;
    expect(host.querySelector('[role="menu"]')).toBeNull();

    act(() => {
      pill.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

    const items = [...host.querySelectorAll('[role="menuitemradio"]')] as HTMLButtonElement[];
    expect(items.map((el) => el.textContent)).toEqual(["0.75x", getString("player_menu_speed_normal"), "1.35x", "2.25x"]);

    act(() => items[2]!.click());
    expect(onSelectPlaybackRate).toHaveBeenCalledWith(1.35);
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });
});

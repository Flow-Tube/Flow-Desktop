import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/api/db", () => ({ getSetting: vi.fn(async () => null), setSetting: vi.fn(async () => {}) }));

import { GraphicEq } from "../../../lib/audio/eq/limits";
import { activeCopy, defaultEqState, selectPreset, withBand } from "../../../lib/audio/eq/stateOps";
import type { EqState } from "../../../lib/audio/eq/models";
import { getString } from "../../../lib/i18n/index";
import { useEqStore } from "../../../store/useEqStore";
import { EqPresetBar } from "./EqPresetBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const button = (label: string) =>
  Array.from(host.querySelectorAll("button")).find((b) => b.textContent === getString(label as never));
const click = (label: string) =>
  act(() => {
    button(label)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
const gains = () => activeCopy(useEqStore.getState().state).curve.bands.map((b) => b.gain);
const render = (state: EqState) => {
  act(() => {
    useEqStore.setState({ state, loaded: true, custom: {} });
    root.render(createElement(EqPresetBar));
  });
};

const customGraphic = (): EqState => ({
  ...defaultEqState(),
  mode: "GRAPHIC",
  graphic: { presetId: null, curve: GraphicEq.curveOf([0, 8, 0, 0, 0, -8.5, 0, 0, 7.5, 0]) },
});

describe("EqPresetBar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  it("offers Revert on an edited Custom graphic curve, and Undo puts it back (#1084)", () => {
    render(customGraphic());
    click("eq_revert");
    expect(gains().every((g) => g === 0)).toBe(true);
    expect(host.textContent).toContain(getString("eq_reset_done"));
    expect(button("eq_revert")).toBeUndefined();

    click("undo");
    expect(gains()).toEqual([0, 8, 0, 0, 0, -8.5, 0, 0, 7.5, 0]);
    expect(host.textContent).not.toContain(getString("eq_reset_done"));
  });

  it("has no Revert for a flat Custom curve or an untouched preset", () => {
    render({ ...defaultEqState(), mode: "GRAPHIC" });
    expect(button("eq_revert")).toBeUndefined();
    render(selectPreset({ ...defaultEqState(), mode: "GRAPHIC" }, "builtin:jazz"));
    expect(button("eq_revert")).toBeUndefined();
  });

  it("drops Undo once the curve changes again, and after six seconds", () => {
    render(customGraphic());
    click("eq_revert");
    act(() => useEqStore.getState().update((s) => withBand(s, 0, { ...activeCopy(s).curve.bands[0]!, gain: 3 })));
    expect(button("undo")).toBeUndefined();

    render(customGraphic());
    click("eq_revert");
    act(() => vi.advanceTimersByTime(6_000));
    expect(button("undo")).toBeUndefined();
  });
});

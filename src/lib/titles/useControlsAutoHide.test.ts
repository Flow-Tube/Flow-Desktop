import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SETTINGS } from "../settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useControlsAutoHide } from "./useControlsAutoHide";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let shown = true;

function Probe() {
  shown = useControlsAutoHide(false).shown;
  return null;
}

const render = () => act(() => root.render(createElement(Probe)));
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("useControlsAutoHide", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    useAppSettingsStore.setState({ values: {} });
    vi.useRealTimers();
  });

  it("hides after 2.4 seconds by default", () => {
    render();
    advance(2300);
    expect(shown).toBe(true);
    advance(200);
    expect(shown).toBe(false);
  });

  it("hides after the chosen delay", () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.PLAYER_CONTROLS_HIDE_DELAY]: "quick" } });
    render();
    advance(1100);
    expect(shown).toBe(false);
  });
});

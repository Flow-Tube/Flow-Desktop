import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GATE_CLOSE_MS, GATE_OPEN_MS, useStoryTurn, type GatePhase } from "./useStoryTurn";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let turn: { shown: number; phase: GatePhase };
function Probe({ page }: { page: number }) {
  turn = useStoryTurn(page);
  return null;
}

let root: Root;
const show = (page: number) => act(() => root.render(createElement(Probe, { page })));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("useStoryTurn", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    root = createRoot(document.createElement("div"));
    show(0);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("shuts the gate, swaps the page behind it, then opens", () => {
    show(1);
    expect(turn).toEqual({ shown: 0, phase: "closing" });
    wait(GATE_CLOSE_MS);
    expect(turn).toEqual({ shown: 1, phase: "opening" });
    wait(GATE_OPEN_MS);
    expect(turn).toEqual({ shown: 1, phase: "idle" });
  });

  it("lands on the newest page when steps come while it shuts", () => {
    show(1);
    show(2);
    wait(GATE_CLOSE_MS);
    expect(turn.shown).toBe(2);
  });

  it("swaps at once when a step comes while it opens", () => {
    show(1);
    wait(GATE_CLOSE_MS);
    show(2);
    expect(turn).toEqual({ shown: 2, phase: "opening" });
  });
});

import { describe, expect, it } from "vitest";
import { SHORT_PANEL_MAX, SHORT_PANEL_MIN, shortStageLayout } from "./shortStageLayout";

/** Height left for the video once `.short-frame` applies its rule, as App.css does. */
function frameHeight(width: number, height: number, wide: boolean) {
  const { sides, panel } = shortStageLayout(width, height, wide);
  return Math.max(Math.min(height, 360), Math.min(((width - sides - panel) * 16) / 9, height));
}

describe("shortStageLayout", () => {
  it("keeps the reporter's Short full height with the full panel (#856)", () => {
    // 1920 x 1080 at 125%: a 1464 x 656 stage, where the video used to drop to 412 px.
    const layout = shortStageLayout(1464, 656, true);
    expect(layout).toEqual({ sides: 504, panel: SHORT_PANEL_MAX, compact: false });
    expect(frameHeight(1464, 656, true)).toBe(656);
  });

  it("narrows the panel before anything else", () => {
    const layout = shortStageLayout(1300, 656, true);
    expect(layout.compact).toBe(false);
    expect(layout.panel).toBeLessThan(SHORT_PANEL_MAX);
    expect(layout.panel).toBeGreaterThanOrEqual(SHORT_PANEL_MIN);
    expect(frameHeight(1300, 656, true)).toBeCloseTo(656, 0);
  });

  it("moves the channel and title onto the video when the panel would go below its minimum", () => {
    const layout = shortStageLayout(1100, 656, true);
    expect(layout.compact).toBe(true);
    expect(layout.sides).toBe(192);
    expect(frameHeight(1100, 656, true)).toBeCloseTo(656, 0);
  });

  it("shrinks the video only when even the compact row is too wide", () => {
    const layout = shortStageLayout(800, 656, false);
    expect(layout).toMatchObject({ compact: true, panel: SHORT_PANEL_MIN });
    expect(frameHeight(800, 656, false)).toBeLessThan(656);
    expect(frameHeight(800, 656, false)).toBeGreaterThanOrEqual(360);
  });

  it("uses the narrower column and gaps below the lg breakpoint", () => {
    expect(shortStageLayout(1400, 600, false)).toEqual({ sides: 468, panel: SHORT_PANEL_MAX, compact: false });
  });
});

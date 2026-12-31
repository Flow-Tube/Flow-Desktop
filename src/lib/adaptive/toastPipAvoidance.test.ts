import { describe, expect, it } from "vitest";
import { computeToastBottomForPip } from "./toastPipAvoidance";

describe("computeToastBottomForPip", () => {
  const phoneBase = {
    viewportHeight: 812,
    baseBottom: 172, // tab bar + music mini-player + 12px gap
    toastHeight: 68,
    toastLeft: 16,
    toastRight: 359,
    topBarHeight: 108,
  };

  it("returns null when no PiP rect is present", () => {
    expect(computeToastBottomForPip({ ...phoneBase, pipRect: null })).toBeNull();
    expect(
      computeToastBottomForPip({
        ...phoneBase,
        pipRect: { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 },
      }),
    ).toBeNull();
  });

  it("raises the toast above a bottom-right floating video player", () => {
    // PiP resting 8px above the music mini-player (bottom=644, height=108 -> top=536)
    const result = computeToastBottomForPip({
      ...phoneBase,
      pipRect: { left: 175, right: 367, top: 536, bottom: 644, width: 192, height: 108 },
    });
    // viewportHeight (812) - pipRect.top (536) + gap (12) = 288
    expect(result).toBe(288);
  });

  it("raises the toast above a bottom-left floating video player on a phone", () => {
    const result = computeToastBottomForPip({
      ...phoneBase,
      pipRect: { left: 8, right: 200, top: 536, bottom: 644, width: 192, height: 108 },
    });
    expect(result).toBe(288);
  });

  it("leaves the toast at its normal place when PiP is in a top corner", () => {
    const result = computeToastBottomForPip({
      ...phoneBase,
      pipRect: { left: 175, right: 367, top: 116, bottom: 224, width: 192, height: 108 },
    });
    expect(result).toBeNull();
  });

  it("leaves the toast alone on a wide screen when PiP is in the opposite bottom corner", () => {
    const result = computeToastBottomForPip({
      viewportHeight: 834,
      baseBottom: 80,
      toastHeight: 68,
      toastLeft: 810,
      toastRight: 1170,
      topBarHeight: 72,
      pipRect: { left: 16, right: 256, top: 610, bottom: 745, width: 240, height: 135 },
    });
    expect(result).toBeNull();
  });

  it("tracks PiP when docked bars slide down or PiP resizes", () => {
    const lowered = computeToastBottomForPip({
      ...phoneBase,
      baseBottom: 46, // tab bar slid down
      pipRect: { left: 175, right: 367, top: 650, bottom: 758, width: 192, height: 108 },
    });
    expect(lowered).toBe(174);
  });

  it("clamps below the top bar on a short landscape screen", () => {
    const result = computeToastBottomForPip({
      viewportHeight: 390,
      baseBottom: 32,
      toastHeight: 68,
      toastLeft: 16,
      toastRight: 374,
      topBarHeight: 64,
      pipRect: { left: 180, right: 382, top: 120, bottom: 340, width: 202, height: 220 },
    });
    // maxBottom = 390 - 64 - 68 - 8 = 250 (instead of 390 - 120 + 12 = 282)
    expect(result).toBe(250);
  });
});

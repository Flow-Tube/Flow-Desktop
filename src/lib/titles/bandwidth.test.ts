import { describe, expect, it } from "vitest";

import { knownBandwidth, rememberBandwidth, startLevelFor } from "./bandwidth";

const levels = [
  { height: 1080, bitrate: 8_000_000 },
  { height: 270, bitrate: 400_000 },
  { height: 720, bitrate: 3_000_000 },
  { height: 2160, bitrate: 20_000_000 },
];

describe("startLevelFor", () => {
  it("starts on the tallest level within the cap the speed carries", () => {
    // 2.5 Mbps leaves 1.75 Mbps: the 270p level, not 1080p at 8 Mbps.
    expect(startLevelFor(levels, 1080, 2_500_000)).toBe(1);
    // 5 Mbps leaves 3.5 Mbps: 720p.
    expect(startLevelFor(levels, 1080, 5_000_000)).toBe(2);
    // A fast link still stops at the cap.
    expect(startLevelFor(levels, 1080, 100_000_000)).toBe(0);
  });

  it("takes the lightest level within the cap when none fits or the speed is unknown", () => {
    expect(startLevelFor(levels, 1080, 200_000)).toBe(1);
    expect(startLevelFor(levels, 1080, null)).toBe(1);
    expect(startLevelFor([], 1080, 5_000_000)).toBe(-1);
  });

  it("uses every level when all are taller than the cap", () => {
    expect(startLevelFor([{ height: 1080, bitrate: 8_000_000 }, { height: 720, bitrate: 3_000_000 }], 480, 5_000_000)).toBe(1);
  });
});

describe("rememberBandwidth", () => {
  it("keeps real readings and ignores noise", () => {
    rememberBandwidth(2_476_000);
    expect(knownBandwidth()).toBe(2_476_000);
    rememberBandwidth(5);
    rememberBandwidth(Number.NaN);
    expect(knownBandwidth()).toBe(2_476_000);
  });
});

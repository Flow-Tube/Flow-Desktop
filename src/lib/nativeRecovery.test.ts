import { describe, expect, it } from "vitest";

import { mayRecover, recordRecovery, type Recoveries } from "./nativeRecovery";

const after = (stops: Array<[string, number]>): Recoveries | null =>
  stops.reduce<Recoveries | null>((last, [videoId, position]) => recordRecovery(last, videoId, position), null);

describe("native player recovery", () => {
  it("gives up on a video that keeps stopping at one place, also when it creeps on", () => {
    expect(mayRecover(null, "a", 2)).toBe(true);
    expect(mayRecover(after([["a", 2], ["a", 3]]), "a", 4)).toBe(true);
    expect(mayRecover(after([["a", 2], ["a", 3], ["a", 4]]), "a", 5)).toBe(false);
  });

  it("starts over further on in the video and with another one", () => {
    const spent = after([["a", 2], ["a", 2], ["a", 2]]);
    expect(mayRecover(spent, "a", 120)).toBe(true);
    expect(mayRecover(spent, "b", 2)).toBe(true);
    expect(recordRecovery(spent, "a", 120).count).toBe(1);
  });

  it("anchors recovery window to the first stop position instead of drifting on subsequent stops", () => {
    const crept = after([["a", 2], ["a", 20], ["a", 30]]);
    expect(crept).toEqual({ videoId: "a", position: 2, count: 3 });
    // Still within 30s of the original stop at 2s -> blocked.
    expect(mayRecover(crept, "a", 31)).toBe(false);
    // >= 30s past the original stop at 2s (even though within 30s of 30s) -> starts a fresh window.
    expect(mayRecover(crept, "a", 32)).toBe(true);
    expect(recordRecovery(crept, "a", 32)).toEqual({ videoId: "a", position: 32, count: 1 });
  });
});

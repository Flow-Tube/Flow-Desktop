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
});

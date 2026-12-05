import { describe, expect, it } from "vitest";

import { nextLead, wantsFineRealign } from "./extraAudioSync";

describe("extra audio sync", () => {
  it("aims the next jump ahead by how far behind the last one landed", () => {
    expect(nextLead(0, -0.4)).toBeCloseTo(0.4);
    expect(nextLead(0.4, 0.05)).toBeCloseTo(0.35);
    expect(nextLead(0.2, 0.5)).toBe(0);
    expect(nextLead(1, -3)).toBe(1.5);
  });

  it("corrects small drift only when it can be heard and things have settled", () => {
    expect(wantsFineRealign(-0.3, 5000)).toBe(true);
    expect(wantsFineRealign(-0.3, 1000)).toBe(false);
    expect(wantsFineRealign(0.1, 9000)).toBe(false);
  });
});

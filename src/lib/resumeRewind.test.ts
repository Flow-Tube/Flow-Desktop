import { describe, expect, it } from "vitest";

import { resumeTarget } from "./resumeRewind";

describe("rewinding on resume", () => {
  it("jumps back after a pause that is long enough, but not before the start", () => {
    expect(resumeTarget(100, 60, { seconds: 10, minPauseSeconds: 30 })).toBe(90);
    expect(resumeTarget(4, 60, { seconds: 10, minPauseSeconds: 30 })).toBe(0);
  });

  it("goes on where it stopped after a short pause or when it is off", () => {
    expect(resumeTarget(100, 20, { seconds: 10, minPauseSeconds: 30 })).toBeNull();
    expect(resumeTarget(100, 600, { seconds: 0, minPauseSeconds: 0 })).toBeNull();
  });
});

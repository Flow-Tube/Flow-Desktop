import { describe, expect, it } from "vitest";

import { FineScrubPull } from "./fineScrub";

describe("the pull up that opens fine scrubbing", () => {
  it("opens once the finger is far enough up, and only once", () => {
    const pull = new FineScrubPull();
    pull.begin(100, 500);
    expect(pull.move(100, 480)).toBe(false);
    expect(pull.move(102, 448)).toBe(true);
    expect(pull.move(102, 400)).toBe(false);
  });

  it("stays closed for a drag along the bar that drifts up", () => {
    const pull = new FineScrubPull();
    pull.begin(100, 500);
    expect([pull.move(140, 482), pull.move(190, 465), pull.move(260, 450)]).toEqual([false, false, false]);
  });
});

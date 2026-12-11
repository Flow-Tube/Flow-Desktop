import { describe, expect, it } from "vitest";

import { coverFit } from "./coverFit";

describe("coverFit", () => {
  it("shows square and portrait art whole", () => {
    expect(coverFit(544, 544, false)).toBe("contain");
    expect(coverFit(400, 600, false)).toBe("contain");
  });

  it("fills the box with wide art", () => {
    expect(coverFit(1280, 720, false)).toBe("cover");
  });

  it("always fills the box with a video frame, bars and all", () => {
    expect(coverFit(480, 360, true)).toBe("cover");
    expect(coverFit(480, 480, true)).toBe("cover");
  });

  it("fills the box when the size is unknown", () => {
    expect(coverFit(0, 0, false)).toBe("cover");
  });
});

import { describe, expect, it } from "vitest";

import type { TitleProgress } from "../api/titles";
import { resumeAtSec } from "./resume";

const row = (positionMs: number, durationMs: number, watched = false): TitleProgress => ({
  rating: null,
  mediaId: "title:m1",
  season: null,
  episode: null,
  positionMs,
  durationMs,
  watched,
  updatedAt: 0,
});

describe("resumeAtSec", () => {
  it("resumes a title left part way", () => {
    expect(resumeAtSec(row(600_000, 6_000_000))).toBe(600);
  });

  it("starts over when barely begun, nearly finished or watched", () => {
    expect(resumeAtSec(undefined)).toBe(0);
    expect(resumeAtSec(row(10_000, 6_000_000))).toBe(0);
    expect(resumeAtSec(row(5_800_000, 6_000_000))).toBe(0);
    expect(resumeAtSec(row(600_000, 6_000_000, true))).toBe(0);
  });
});

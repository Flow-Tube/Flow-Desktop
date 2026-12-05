import { describe, expect, it } from "vitest";

import { formatAirDate } from "./format";

describe("formatAirDate", () => {
  it("formats TMDB dates as the same calendar day", () => {
    expect(formatAirDate("2013-04-07")).toBe(new Date(2013, 3, 7).toLocaleDateString(undefined, { dateStyle: "medium" }));
  });

  it("ignores missing and malformed dates", () => {
    expect(formatAirDate(null)).toBeNull();
    expect(formatAirDate("2013")).toBeNull();
  });
});

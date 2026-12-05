import { describe, expect, it } from "vitest";

import { departmentLabel, lifeLine, yearsBetween } from "./personFacts";

describe("person facts", () => {
  it("counts whole years up to the day", () => {
    expect(yearsBetween("1967-10-03", "2026-10-02")).toBe(58);
    expect(yearsBetween("1967-10-03", "2026-10-03")).toBe(59);
    expect(yearsBetween(null, "2026-10-03")).toBeNull();
  });

  it("says born with an age, or died with the age then", () => {
    expect(lifeLine("1967-10-03", null, "2026-12-01")).toContain("(age 59)");
    expect(lifeLine("1937-04-22", "2020-01-01", "2026-12-01")).toContain("(aged 82)");
    expect(lifeLine(null, null, "2026-12-01")).toBeNull();
  });

  it("names known departments and keeps the rest", () => {
    expect(departmentLabel("Directing")).toBe("Directing");
    expect(departmentLabel("Visual Effects")).toBe("Visual Effects");
  });
});

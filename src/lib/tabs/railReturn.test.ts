import { describe, expect, it } from "vitest";
import { createEntry } from "./tabHistory";
import { isRailReturn, lastVisitKey } from "./railReturn";

describe("lastVisitKey", () => {
  const entries = [createEntry("/"), createEntry("/watch/a"), createEntry("/subscriptions"), createEntry("/"), createEntry("/watch/b"), createEntry("/")];

  it("finds the latest earlier visit to the page", () => {
    expect(lastVisitKey(entries, 5, "/")).toBe(entries[3]!.key);
  });

  it("matches the query too", () => {
    expect(lastVisitKey(entries, 5, "/?tab=1")).toBeNull();
  });

  it("finds nothing for a page not seen before in this tab", () => {
    expect(lastVisitKey(entries, 5, "/library")).toBeNull();
  });
});

describe("isRailReturn", () => {
  it("reads only its own flag", () => {
    expect(isRailReturn({ railReturn: true })).toBe(true);
    expect(isRailReturn({ railReturn: "yes" })).toBe(false);
    expect(isRailReturn({ searchFilters: {} })).toBe(false);
    expect(isRailReturn(undefined)).toBe(false);
  });
});

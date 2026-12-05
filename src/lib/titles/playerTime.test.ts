import { describe, expect, it } from "vitest";

import { formatPlayerTime } from "./playerTime";

describe("formatPlayerTime", () => {
  it("shows hours only when there are some", () => {
    expect(formatPlayerTime(65)).toBe("1:05");
    expect(formatPlayerTime(3723.9)).toBe("1:02:03");
    expect(formatPlayerTime(Number.NaN)).toBe("0:00");
  });
});

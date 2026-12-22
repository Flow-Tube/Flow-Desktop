import { describe, expect, it } from "vitest";

import { addUse, dayOf, limitStep } from "./dailyLimit";

const NOON = new Date(2026, 11, 22, 12).getTime();
const MINUTE = 60_000;

describe("daily limit", () => {
  it("adds up one day and starts the next from nothing", () => {
    const today = addUse(addUse(null, NOON, 5_000), NOON + 5_000, 5_000);
    expect(today).toEqual({ day: dayOf(NOON), ms: 10_000 });
    expect(addUse(today, NOON + 24 * 60 * MINUTE, 5_000).ms).toBe(5_000);
  });

  it("doesn't count hours the app was closed", () => {
    expect(addUse(null, NOON, 3 * 60 * MINUTE).ms).toBe(5 * MINUTE);
  });

  it("warns once, five minutes before the end", () => {
    const limit = 30 * MINUTE;
    expect(limitStep(24 * MINUTE, 24.9 * MINUTE, limit)).toBe("ok");
    expect(limitStep(24.9 * MINUTE, 25 * MINUTE, limit)).toBe("warn");
    expect(limitStep(25 * MINUTE, 26 * MINUTE, limit)).toBe("ok");
    expect(limitStep(29.9 * MINUTE, 30 * MINUTE, limit)).toBe("reached");
  });

  it("gives no warning when the whole limit is shorter than that", () => {
    expect(limitStep(0, MINUTE, 5 * MINUTE)).toBe("ok");
  });
});

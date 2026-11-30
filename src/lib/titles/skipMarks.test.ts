import { describe, expect, it } from "vitest";

import { activeMark } from "./skipMarks";

describe("activeMark", () => {
  const marks = [
    { kind: "intro" as const, startMs: 3_000, endMs: 93_000 },
    { kind: "credits" as const, startMs: 1_400_000, endMs: null },
  ];
  it("finds the mark under the playhead, and none just before its end", () => {
    expect(activeMark(marks, 10_000, 1_500_000)?.kind).toBe("intro");
    expect(activeMark(marks, 92_800, 1_500_000)).toBeNull();
    expect(activeMark(marks, 200_000, 1_500_000)).toBeNull();
    expect(activeMark(marks, 1_450_000, 1_500_000)?.kind).toBe("credits");
  });
});

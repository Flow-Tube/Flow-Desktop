import { describe, expect, it } from "vitest";

import { activeMark, markAt, markSpans } from "./skipMarks";

describe("markSpans", () => {
  it("places marks as percentages, open credits to the end, and drops what falls outside", () => {
    const spans = markSpans(
      [
        { kind: "intro", startMs: 0, endMs: 100_000 },
        { kind: "credits", startMs: 900_000, endMs: null },
        { kind: "recap", startMs: 2_000_000, endMs: 2_100_000 },
      ],
      1_000_000,
    );
    expect(spans.map((s) => [s.mark.kind, s.left, s.width])).toEqual([
      ["intro", 0, 10],
      ["credits", 90, 10],
    ]);
    expect(markSpans([{ kind: "intro", startMs: 0, endMs: 1 }], 0)).toEqual([]);
  });

  it("names the mark under a point, up to its very end", () => {
    const marks = [{ kind: "intro" as const, startMs: 3_000, endMs: 93_000 }];
    expect(markAt(marks, 92_900, 1_000_000)?.kind).toBe("intro");
    expect(markAt(marks, 93_000, 1_000_000)).toBeNull();
  });
});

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

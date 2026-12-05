import { describe, expect, it } from "vitest";

import { placeCues, retimeCues } from "./cueAdjust";

describe("cue adjustments", () => {
  it("moves cues by the change in offset, never twice", () => {
    const cues = [{ startTime: 10, endTime: 12 }, { startTime: 0.2, endTime: 1 }];
    retimeCues(cues, 0.5);
    expect(cues[0]).toEqual({ startTime: 10.5, endTime: 12.5 });
    retimeCues(cues, 0.5);
    expect(cues[0]).toEqual({ startTime: 10.5, endTime: 12.5 });
    retimeCues(cues, -0.5);
    expect(cues[0]).toEqual({ startTime: 9.5, endTime: 11.5 });
    expect(cues[1]!.startTime).toBe(0);
  });

  it("puts cue bottoms at the shared position", () => {
    const cue = { line: "auto" as number | "auto", snapToLines: true, lineAlign: "start" };
    placeCues([cue], 12);
    expect(cue).toEqual({ line: 88, snapToLines: false, lineAlign: "end" });
  });
});

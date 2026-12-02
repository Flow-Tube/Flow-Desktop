import { describe, expect, it } from "vitest";

import { judgeStart } from "./startWatch";

describe("start watchdog", () => {
  it("waits on a stream whose data keeps arriving, saying it is slow after 8 s", () => {
    expect(judgeStart({ elapsedMs: 3_000, idleMs: 500 }).verdict).toBe("wait");
    expect(judgeStart({ elapsedMs: 9_000, idleMs: 500 }).verdict).toBe("slow");
    // Past the old flat 25 s, still arriving: still waiting.
    expect(judgeStart({ elapsedMs: 40_000, idleMs: 1_000 }).verdict).toBe("slow");
  });

  it("gives up when data stops or the picture never comes", () => {
    expect(judgeStart({ elapsedMs: 12_000, idleMs: 10_000 })).toEqual({ verdict: "fail", detail: "no data for 10 s while starting" });
    expect(judgeStart({ elapsedMs: 60_000, idleMs: 200 })).toEqual({ verdict: "fail", detail: "no picture after 60 s" });
  });

  it("keeps the flat 25 s for streams the relay doesn't count", () => {
    expect(judgeStart({ elapsedMs: 20_000, idleMs: null }).verdict).toBe("slow");
    expect(judgeStart({ elapsedMs: 25_000, idleMs: null })).toEqual({ verdict: "fail", detail: "no picture after 25 s" });
  });
});

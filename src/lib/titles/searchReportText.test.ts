import { describe, expect, it } from "vitest";

import type { SearchReport } from "../api/mediaExt";
import { searchCounts, searchesText, sortedSources } from "./searchReportText";

const report: SearchReport = {
  mediaId: "title:m603",
  title: "The Matrix",
  startedAt: Date.UTC(2026, 11, 1, 12, 0, 0),
  tookMs: 10_200,
  done: true,
  sources: [
    { source: "Slow", outcome: { kind: "timedOut" }, afterMs: 10_000 },
    { source: "Spanish", outcome: { kind: "otherLanguage" }, afterMs: 0 },
    { source: "B", outcome: { kind: "found", streams: 2, external: 0 }, afterMs: 1_500 },
    { source: "A", outcome: { kind: "found", streams: 1, external: 0 }, afterMs: 900 },
    { source: "Broken", outcome: { kind: "failed", why: "network: refused" }, afterMs: 300 },
    { source: "Torrents", outcome: { kind: "found", streams: 0, external: 300 }, afterMs: 1_900 },
  ],
};

describe("search reports", () => {
  it("puts sources that found streams first, by when they answered", () => {
    expect(sortedSources(report).map((s) => s.source)).toEqual(["A", "B", "Torrents", "Broken", "Slow", "Spanish"]);
  });

  it("counts outcomes", () => {
    expect(searchCounts(report)).toEqual({ found: 3, failed: 1, timedOut: 1, skipped: 1 });
  });

  it("writes a plain text report", () => {
    const text = searchesText([report]);
    expect(text.split("\n")[0]).toBe("The Matrix (title:m603) 2026-12-01T12:00:00.000Z 10.2 s");
    expect(text).toContain("  A: 1 stream (0.9 s)");
    expect(text).toContain("  Broken: Failed: network: refused (0.3 s)");
    expect(text).toContain("  Spanish: Skipped, made for another language");
    expect(text).toContain("  Torrents: 300 for another app (1.9 s)");
  });
});

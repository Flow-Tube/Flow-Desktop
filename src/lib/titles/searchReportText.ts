import type { SearchReport, SourceOutcome } from "../api/mediaExt";
import { getPlural, getString } from "../i18n/index";

const seconds = (ms: number) => (ms / 1000).toFixed(1);

export function outcomeText(outcome: SourceOutcome): string {
  switch (outcome.kind) {
    case "found":
      if (outcome.external === 0) return getPlural("titles_diag_found", outcome.streams);
      return outcome.streams === 0
        ? getString("titles_diag_external_only", outcome.external)
        : getString("titles_diag_found_external", outcome.streams, outcome.external);
    case "nothing":
      return getString("titles_diag_nothing");
    case "timedOut":
      return getString("titles_diag_timed_out");
    case "failed":
      return getString("titles_diag_failed", outcome.why);
    case "otherLanguage":
      return getString("titles_diag_other_language");
  }
}

/** Sources that found something first, then the rest by when they answered. */
export function sortedSources(report: SearchReport): SearchReport["sources"] {
  const rank = (o: SourceOutcome) => ({ found: 0, nothing: 1, failed: 2, timedOut: 3, otherLanguage: 4 })[o.kind];
  return [...report.sources].sort((a, b) => rank(a.outcome) - rank(b.outcome) || a.afterMs - b.afterMs);
}

export function searchCounts(report: SearchReport): { found: number; failed: number; timedOut: number; skipped: number } {
  const count = (kind: SourceOutcome["kind"]) => report.sources.filter((s) => s.outcome.kind === kind).length;
  return { found: count("found"), failed: count("failed"), timedOut: count("timedOut"), skipped: count("otherLanguage") };
}

/** The searches as plain text, for a bug report. */
export function searchesText(reports: SearchReport[]): string {
  return reports
    .map((report) => {
      const head = `${report.title || report.mediaId} (${report.mediaId}) ${new Date(report.startedAt).toISOString()} ${
        report.done ? `${seconds(report.tookMs)} s` : "still searching"
      }`;
      const lines = sortedSources(report).map(
        (s) => `  ${s.source}: ${outcomeText(s.outcome)}${s.outcome.kind === "otherLanguage" ? "" : ` (${seconds(s.afterMs)} s)`}`,
      );
      return [head, ...lines].join("\n");
    })
    .join("\n\n");
}

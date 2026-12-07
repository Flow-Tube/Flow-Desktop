import { ChevronDown, Copy, RefreshCw } from "lucide-react";

import { copyText } from "../../lib/clipboard";
import { getString } from "../../lib/i18n/index";
import { outcomeText, searchCounts, searchesText, sortedSources } from "../../lib/titles/searchReportText";
import { useRecentSearches } from "../../lib/titles/useRecentSearches";
import { useTitlesEnabled } from "../../lib/titles/useTitlesEnabled";
import { useUiStore } from "../../store/useUiStore";
import { Button } from "../ui/Button";

const TONE = {
  found: "text-chrome-green-400",
  nothing: "text-chrome-neutral-400",
  failed: "text-chrome-red-400",
  timedOut: "text-chrome-amber-400",
  otherLanguage: "text-chrome-neutral-500",
} as const;

/** What each Movies & TV source answered in the last searches; shown while Movies & TV is on. */
export function TitleSearchesSection() {
  const enabled = useTitlesEnabled();
  const { searches, refresh } = useRecentSearches(enabled);
  const showToast = useUiStore((state) => state.showToast);
  if (!enabled) return null;

  const copy = async () => {
    const ok = await copyText(searchesText(searches));
    showToast({ variant: ok ? "success" : "error", message: getString(ok ? "titles_diag_copied" : "diagnostics_copy_failed") });
  };

  return (
    <div className="max-w-3xl space-y-3 rounded-2xl surface-panel p-5">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">{getString("titles_diag_heading")}</h3>
      <p className="text-sm text-chrome-neutral-400">{getString("titles_diag_body")}</p>
      {searches.length === 0 ? (
        <p className="text-sm text-chrome-neutral-500">{getString("titles_diag_empty")}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {searches.map((report) => {
            const counts = searchCounts(report);
            return (
              <li key={`${report.mediaId}:${report.startedAt}`}>
                <details className="group rounded-xl bg-surface-container-low">
                  <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-200 ease-out hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <span className="min-w-0 flex-1">
                      <bdi className="block truncate text-sm font-medium text-chrome-neutral-100">{report.title || report.mediaId}</bdi>
                      <span className="block truncate text-xs tabular-nums text-chrome-neutral-400">
                        {getString("titles_diag_summary", counts.found, counts.failed, counts.timedOut, counts.skipped)}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-chrome-neutral-500">
                      {new Date(report.startedAt).toLocaleTimeString()} · {report.done ? `${(report.tookMs / 1000).toFixed(1)} s` : getString("titles_diag_searching")}
                    </span>
                    <ChevronDown size={16} className="shrink-0 text-chrome-neutral-500 transition-transform duration-200 ease-out group-open:rotate-180" />
                  </summary>
                  <ul className="flex flex-col gap-0.5 px-3 pb-3">
                    {sortedSources(report).map((source) => (
                      <li key={source.source} className="flex items-baseline gap-3 text-xs">
                        <bdi className="w-40 shrink-0 truncate text-chrome-neutral-200">{source.source}</bdi>
                        <span className={`min-w-0 flex-1 break-words ${TONE[source.outcome.kind]}`}>{outcomeText(source.outcome)}</span>
                        {source.outcome.kind === "otherLanguage" ? null : (
                          <span className="shrink-0 tabular-nums text-chrome-neutral-500">{(source.afterMs / 1000).toFixed(1)} s</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => void copy()} disabled={searches.length === 0}>
          <Copy size={14} />
          {getString("titles_diag_copy")}
        </Button>
        <Button variant="ghost" size="sm" onClick={refresh}>
          <RefreshCw size={14} />
          {getString("diagnostics_refresh")}
        </Button>
      </div>
    </div>
  );
}

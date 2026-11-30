import { useNavigate } from "react-router-dom";
import { Bookmark, Bug, CloudOff, Film, KeyRound, PackageX, SearchX, ShieldAlert, ShieldX, Timer } from "lucide-react";

import type { BackendApiError } from "../../lib/api/errors";
import { getString, type StringKey } from "../../lib/i18n/index";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { SkeletonLoader } from "../ui/SkeletonLoader";

export function TitlesLoading({ rows = 2 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-8" aria-busy="true" aria-label={getString("loading")}>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex flex-col gap-3">
          <SkeletonLoader type="title" className="h-5 w-48" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 8 }, (_, card) => (
              <SkeletonLoader key={card} className="aspect-[2/3] h-auto w-[140px] shrink-0 rounded-xl sm:w-[160px]" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

interface ErrorCopy {
  icon: typeof Film;
  title: StringKey;
  body?: StringKey;
  /** Where the fix is: the Content settings (TMDB key) or the Extensions page (sources). */
  settings?: "content" | "extensions";
  /** Retrying can't help; only the user changing something can. */
  final?: boolean;
}

function copyFor(kind: string): ErrorCopy {
  switch (kind) {
    case "titlesKeyMissing":
      return { icon: KeyRound, title: "titles_error_key_missing_title", body: "titles_error_key_missing_body", settings: "content" };
    case "titlesKeyRejected":
      return { icon: KeyRound, title: "titles_error_key_rejected_title", body: "titles_error_key_rejected_body", settings: "content" };
    case "network":
      return { icon: CloudOff, title: "titles_error_offline_title", body: "titles_error_offline_body" };
    case "rateLimited":
      return { icon: Timer, title: "titles_error_rate_limited_title", body: "titles_error_rate_limited_body" };
    case "contentNotAvailable":
      return { icon: SearchX, title: "titles_error_not_found_title" };
    case "extensionBlocked":
      return { icon: ShieldAlert, title: "titles_error_source_blocked_title", body: "titles_error_source_blocked_body" };
    case "extensionFailed":
      return { icon: Bug, title: "titles_error_source_failed_title", body: "titles_error_source_failed_body" };
    case "noSourcesFound":
      return { icon: SearchX, title: "titles_error_no_sources_title", body: "titles_error_no_sources_body", settings: "extensions" };
    case "extensionRepoUntrusted":
      return { icon: ShieldX, title: "titles_error_repo_untrusted_title", body: "titles_error_repo_untrusted_body", settings: "extensions", final: true };
    case "extensionIncompatible":
      return { icon: PackageX, title: "titles_error_incompatible_title", body: "titles_error_incompatible_body", final: true };
    default:
      return { icon: Film, title: "titles_error_generic_title" };
  }
}

/** A specific, actionable state for each way TMDB or a source can fail. */
export function TitlesError({ error, onRetry }: { error: BackendApiError; onRetry: () => void }) {
  const navigate = useNavigate();
  const copy = copyFor(error.kind);
  return (
    <EmptyState icon={copy.icon} title={getString(copy.title)} body={copy.body ? getString(copy.body) : undefined}>
      <div className="flex flex-wrap justify-center gap-2">
        {copy.settings ? (
          <Button
            type="button"
            onClick={() => (copy.settings === "extensions" ? navigate("/sponsorblock") : navigate("/settings", { state: { settingsCategory: "content" } }))}
          >
            {getString(copy.settings === "extensions" ? "titles_open_extensions" : "titles_open_settings")}
          </Button>
        ) : null}
        {error.kind !== "contentNotAvailable" && !copy.final && (
          <Button type="button" variant={copy.settings ? "tonal" : "primary"} onClick={onRetry}>
            {getString("retry")}
          </Button>
        )}
      </div>
    </EmptyState>
  );
}

/** TMDB's terms ask for its logo next to the notice, smaller than Flow's own branding. */
export function TmdbAttribution() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <img src="/tmdb-logo.svg" alt={getString("titles_tmdb_logo_alt")} className="h-3 w-auto shrink-0" />
      <p className="text-xs text-chrome-neutral-500">{getString("titles_tmdb_attribution")}</p>
    </div>
  );
}

/** Where the watchlist shelf goes while it is empty. */
export function WatchlistEmpty() {
  return (
    <div className="surface-panel flex items-center gap-3 rounded-2xl px-4 py-3">
      <Bookmark className="h-5 w-5 shrink-0 text-chrome-neutral-400" />
      <div className="min-w-0">
        <p className="text-sm font-medium text-chrome-neutral-100">{getString("titles_watchlist_empty_title")}</p>
        <p className="text-xs text-chrome-neutral-400">{getString("titles_watchlist_empty_body")}</p>
      </div>
    </div>
  );
}

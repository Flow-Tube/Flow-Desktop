import { useEffect, useRef } from "react";
import { Loader2, Play, X } from "lucide-react";

import { BackendApiError } from "../../../lib/api/errors";
import type { RankedStream, ResolveUpdate } from "../../../lib/api/mediaExt";
import { joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { TitlesError } from "../TitleStates";
import { ExternalResults } from "./ExternalResults";
import { sizeLabel } from "./streamDetails";

function streamDetails(stream: RankedStream): string {
  return joinIsolated([
    stream.height ? getString("titles_quality_height", stream.height) : null,
    stream.kind.toUpperCase(),
    sizeLabel(stream.sizeBytes),
    stream.audioLangs.length > 0 ? stream.audioLangs.map((l) => l.toUpperCase()).join(", ") : null,
    stream.subtitleLangs.length > 0 ? getString("titles_subtitles_langs", stream.subtitleLangs.map((l) => l.toUpperCase()).join(", ")) : null,
    stream.burnedSubLangs.length > 0 ? getString("titles_burned_subs", stream.burnedSubLangs.map((l) => l.toUpperCase()).join(", ")) : null,
  ]);
}

interface SourcePickerProps {
  title: string;
  detail: string | null;
  update: ResolveUpdate | null;
  error: BackendApiError | null;
  /** The stream being opened, if any. */
  opening: number | null;
  /** Autoplay is waiting for slower sources before starting the best match. */
  autoplayPending: boolean;
  onPick: (stream: RankedStream) => void;
  onRetry: () => void;
  onClose: () => void;
}

/** The streams found for a movie or episode, best first, while sources are still answering. */
export function SourcePicker({ title, detail, update, error, opening, autoplayPending, onPick, onRetry, onClose }: SourcePickerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const streams = update?.streams ?? [];
  const searching = !error && !update?.done;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const finishedEmpty = update?.done && update.errorKind;
  return (
    <div className="fixed inset-0 z-[65] grid place-items-center bg-chrome-black/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={getString("titles_sources_title", title)}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-surface-container"
      >
        <div className="flex items-start gap-3 px-5 pb-3 pt-5">
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="truncate text-lg font-bold text-chrome-neutral-100">{title}</h2>
            {detail ? <p dir="auto" className="truncate text-sm text-chrome-neutral-400">{detail}</p> : null}
            <p className="mt-1 flex items-center gap-2 text-xs text-chrome-neutral-400" aria-live="polite">
              {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {autoplayPending
                ? getString("titles_sources_starting")
                : searching
                  ? streams.length > 0
                    ? getPlural("titles_sources_found_searching", streams.length)
                    : getString("titles_sources_searching")
                  : streams.length > 0
                    ? getPlural("titles_sources_found", streams.length)
                    : null}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={getString("close")}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {error ? (
            <TitlesError error={error} onRetry={onRetry} />
          ) : finishedEmpty ? (
            <TitlesError error={new BackendApiError("", update.errorKind ?? "noSourcesFound", null)} onRetry={onRetry} />
          ) : (
            <ul className="flex flex-col gap-1">
              {streams.map((stream, index) => (
                <li key={stream.id}>
                  <button
                    type="button"
                    disabled={opening !== null}
                    onClick={() => onPick(stream)}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-start transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-200">
                      {opening === stream.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <bdi className="truncate text-sm font-medium text-chrome-neutral-100">{stream.label}</bdi>
                        {index === 0 ? (
                          <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">{getString("titles_sources_best")}</span>
                        ) : null}
                      </span>
                      <span className="block truncate text-xs tabular-nums text-chrome-neutral-400">{streamDetails(stream)}</span>
                    </span>
                    <span className="max-w-[40%] shrink-0 truncate text-end text-xs text-chrome-neutral-500">
                      {stream.host ? joinIsolated([stream.source, stream.host], " · ") : stream.source}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!error ? <ExternalResults resolveId={update?.resolveId ?? null} results={update?.external ?? []} /> : null}
        </div>

        {update && update.failures.length > 0 && streams.length > 0 ? (
          <p className="border-t border-outline-soft px-5 py-3 text-xs text-chrome-neutral-500">
            {getPlural("titles_sources_failed", update.failures.length)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

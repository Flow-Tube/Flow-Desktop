import { useState } from "react";
import { Check, Copy, HardDrive, HardDriveDownload, Loader2, RefreshCw } from "lucide-react";

import type { ExternalStream } from "../../../lib/api/mediaExt";
import { copyText } from "../../../lib/clipboard";
import { getString } from "../../../lib/i18n/index";
import type { TitleSources } from "../../../store/useTitlePlayerStore";
import { useUiStore } from "../../../store/useUiStore";
import { SlowStreamNote } from "../watch/SlowStreamNote";
import { streamDetails, streamOrigin } from "../watch/streamDetails";

const ROW =
  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start transition-colors duration-200 ease-out hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60";

interface TitleSourcePaneProps {
  sources: TitleSources;
  /** The stream playing, as its search and id. */
  current: { resolveId: string; streamId: number };
  /** Opens a stream where the viewer is; rejects when it won't open. */
  onPick: (streamId: number) => Promise<void>;
  onSearchAgain: () => void;
  /** Set while a download or the viewer's own file plays from disk: what to say about it. */
  saved?: { detail: string; label?: string; file?: boolean } | null;
}

/** The player's list of found streams, to move to another source or server mid-watch. */
export function TitleSourcePane({ sources, current, onPick, onSearchAgain, saved = null }: TitleSourcePaneProps) {
  const [opening, setOpening] = useState<number | null>(null);
  const showToast = useUiStore((s) => s.showToast);
  const playingId = sources.resolveId === current.resolveId ? current.streamId : null;

  const pick = async (streamId: number) => {
    setOpening(streamId);
    try {
      await onPick(streamId);
    } catch {
      showToast({ variant: "error", message: getString("titles_sources_open_failed") });
    } finally {
      setOpening(null);
    }
  };

  const copy = async (result: ExternalStream) => {
    const copied = await copyText(result.link);
    showToast(
      copied
        ? { variant: "success", message: getString(result.kind === "torrent" ? "titles_external_magnet_copied" : "titles_external_link_copied") }
        : { variant: "error", message: getString("titles_external_copy_failed") },
    );
  };

  return (
    <div className="flex flex-col gap-1">
      {saved ? (
        <div aria-current="true" className="flex items-center gap-3 rounded-lg bg-chrome-white/10 px-3 py-2">
          {saved.file ? <HardDrive size={17} className="shrink-0 text-primary" /> : <HardDriveDownload size={17} className="shrink-0 text-primary" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-chrome-zinc-100">{saved.label ?? getString("titles_download_source_saved")}</span>
            <bdi className="block truncate text-xs tabular-nums text-chrome-zinc-400">{saved.detail}</bdi>
          </span>
          <Check size={17} className="shrink-0 text-chrome-white" />
        </div>
      ) : null}
      <ul className="max-h-64 space-y-0.5 overflow-y-auto pe-1 select-scrollbar-hidden">
        {sources.streams.map((stream) => (
          <li key={stream.id}>
            <button
              type="button"
              disabled={opening !== null || stream.id === playingId}
              aria-current={stream.id === playingId}
              onClick={() => void pick(stream.id)}
              className={`${ROW} disabled:cursor-default ${stream.id === playingId ? "disabled:opacity-100" : ""}`}
            >
              <span className="min-w-0 flex-1">
                <bdi className="block truncate text-sm font-medium text-chrome-zinc-100">{stream.label}</bdi>
                <span className="block truncate text-xs tabular-nums text-chrome-zinc-400">{streamDetails(stream)}</span>
                <SlowStreamNote show={stream.tooHeavy} />
                <bdi className="block truncate text-xs text-chrome-zinc-500">{streamOrigin(stream)}</bdi>
              </span>
              {opening === stream.id ? (
                <Loader2 size={17} className="shrink-0 animate-spin text-chrome-zinc-300" />
              ) : stream.id === playingId ? (
                <Check size={17} className="shrink-0 text-chrome-white" />
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      {sources.external.length > 0 ? (
        <div className="border-t border-chrome-white/10 pt-1">
          <p className="px-3 pb-0.5 pt-1.5 text-xs font-semibold text-chrome-zinc-400">{getString("titles_external_title")}</p>
          <ul className="max-h-32 space-y-0.5 overflow-y-auto pe-1 select-scrollbar-hidden">
            {sources.external.map((result) => (
              <li key={result.link}>
                <button type="button" onClick={() => void copy(result)} className={ROW}>
                  <bdi className="min-w-0 flex-1 truncate text-sm text-chrome-zinc-200" title={result.title}>
                    {result.title}
                  </bdi>
                  <Copy size={15} aria-label={getString(result.kind === "torrent" ? "titles_external_copy_magnet" : "titles_external_copy_link")} className="shrink-0 text-chrome-zinc-400" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="border-t border-chrome-white/10 pt-1">
        <button type="button" disabled={!sources.done} onClick={onSearchAgain} className={`${ROW} text-sm font-medium text-chrome-zinc-100`}>
          {sources.done ? <RefreshCw size={16} className="shrink-0 text-chrome-zinc-300" /> : <Loader2 size={16} className="shrink-0 animate-spin text-chrome-zinc-300" />}
          {getString(sources.done ? (saved ? "titles_download_search_online" : "titles_sources_search_again") : "titles_sources_searching")}
        </button>
      </div>
    </div>
  );
}

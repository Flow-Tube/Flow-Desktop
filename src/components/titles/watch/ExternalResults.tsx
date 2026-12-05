import { Copy, ExternalLink, FileVideo, Magnet } from "lucide-react";

import { openExternal, type ExternalStream } from "../../../lib/api/mediaExt";
import { copyText } from "../../../lib/clipboard";
import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { useExternalPlayers } from "../../../lib/titles/useExternalPlayers";
import { useUiStore } from "../../../store/useUiStore";
import { sizeLabel } from "./streamDetails";

function details(result: ExternalStream): string {
  return joinIsolated([
    result.height ? getString("titles_quality_height", result.height) : null,
    sizeLabel(result.sizeBytes),
    result.seeders !== null ? getString("titles_external_seeders", result.seeders) : null,
    result.source,
  ]);
}

const ICON_BUTTON =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const TEXT_BUTTON =
  "h-8 shrink-0 rounded-full px-3 text-xs font-medium text-chrome-neutral-200 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Torrents and files the built-in player can't open, with ways to hand them to another app. */
export function ExternalResults({ resolveId, results }: { resolveId: string | null; results: ExternalStream[] }) {
  const showToast = useUiStore((s) => s.showToast);
  const players = useExternalPlayers();
  if (results.length === 0) return null;

  const open = async (result: ExternalStream, player: string | null) => {
    if (!resolveId) return;
    try {
      await openExternal(resolveId, result.link, player);
    } catch {
      showToast({ variant: "error", message: getString(result.kind === "torrent" ? "titles_external_no_torrent_app" : "titles_external_open_failed") });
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
    <section className="mt-3 border-t border-outline-soft pt-3">
      <h3 className="px-3 text-sm font-semibold text-chrome-neutral-200">{getString("titles_external_title")}</h3>
      <p className="px-3 pb-2 text-xs text-chrome-neutral-500">{getString("titles_external_body")}</p>
      <ul className="flex flex-col gap-1">
        {results.map((result) => (
          <li key={result.link} className="flex items-center gap-3 rounded-2xl px-3 py-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-300">
              {result.kind === "torrent" ? <Magnet className="h-4 w-4" /> : <FileVideo className="h-4 w-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <bdi className="block truncate text-sm text-chrome-neutral-100" title={result.title}>
                {result.title}
              </bdi>
              <span className="block truncate text-xs tabular-nums text-chrome-neutral-400">{details(result)}</span>
            </span>
            {result.kind === "torrent" ? (
              <button type="button" onClick={() => void open(result, null)} className={TEXT_BUTTON}>
                <span className="flex items-center gap-1.5">
                  <ExternalLink className="h-3.5 w-3.5" />
                  {getString("titles_external_open_torrent")}
                </span>
              </button>
            ) : (
              players.map((player) => (
                <button key={player.id} type="button" onClick={() => void open(result, player.id)} className={TEXT_BUTTON}>
                  {getString("titles_external_open_in", player.name)}
                </button>
              ))
            )}
            <button
              type="button"
              onClick={() => void copy(result)}
              title={getString(result.kind === "torrent" ? "titles_external_copy_magnet" : "titles_external_copy_link")}
              aria-label={getString(result.kind === "torrent" ? "titles_external_copy_magnet" : "titles_external_copy_link")}
              className={ICON_BUTTON}
            >
              <Copy className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

import { useState } from "react";
import { Ban, Check, ChevronDown, Film, Search } from "lucide-react";

import type { LocalMatch, MatchChoice } from "../../lib/api/titleLocalMatches";
import { joinIsolated } from "../../lib/direction";
import { getPlural, getString } from "../../lib/i18n/index";
import { parseEpisodeId } from "../../lib/titleId";
import { needsReview, useLocalMatchesStore } from "../../store/useLocalMatchesStore";
import { useUiStore } from "../../store/useUiStore";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { LocalMatchSearchDialog } from "./LocalMatchSearchDialog";

/** "Arrival (2016)" for a movie, "Breaking Bad · S1 E2" for an episode. */
function matchName(match: LocalMatch): string {
  const episode = match.mediaId ? parseEpisodeId(match.mediaId) : null;
  if (episode) return joinIsolated([match.title, getString("titles_episode_short", episode.season, episode.episode)]);
  return match.year ? `${match.title} (${match.year})` : match.title;
}

function MatchRow({ match, onFind }: { match: LocalMatch; onFind: () => void }) {
  const choose = useLocalMatchesStore((s) => s.choose);
  const showToast = useUiStore((s) => s.showToast);
  const save = (choice: MatchChoice | null) =>
    choose(match.fileId, choice).catch((error) => {
      console.error("Failed to save a local file match", error);
      showToast({ variant: "error", message: getString("local_matches_save_failed") });
    });
  const found = match.mediaId !== null;
  return (
    <li className="flex items-center gap-3 rounded-xl bg-surface-container px-3 py-2">
      {match.poster ? (
        <img src={match.poster} alt="" loading="lazy" decoding="async" className="h-[46px] w-8 shrink-0 rounded-md object-cover" />
      ) : (
        <span className="grid h-[46px] w-8 shrink-0 place-items-center rounded-md bg-surface-container-high text-chrome-neutral-500">
          <Film size={14} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p dir="auto" className="truncate text-sm font-medium text-chrome-neutral-100">
          {found ? matchName(match) : getString("local_matches_none")}
        </p>
        <p dir="auto" className="truncate text-xs text-chrome-neutral-400" title={`${match.location}/${match.fileName}`}>
          {joinIsolated([`${match.location}/${match.fileName}`, found ? getString("local_matches_likely") : null])}
        </p>
      </div>
      {found && match.mediaId && (
        <Button
          type="button"
          size="sm"
          variant="tonal"
          onClick={() => void save({ mediaId: match.mediaId!, title: match.title, year: match.year, poster: match.poster })}
        >
          <Check size={15} />
          {getString("local_matches_confirm")}
        </Button>
      )}
      <IconButton aria-label={getString("local_matches_find")} title={getString("local_matches_find")} onClick={onFind}>
        <Search size={16} />
      </IconButton>
      <IconButton aria-label={getString("local_matches_not_title")} title={getString("local_matches_not_title")} onClick={() => void save(null)}>
        <Ban size={16} />
      </IconButton>
    </li>
  );
}

/**
 * The videos matched to a movie or an episode with too little certainty, and the ones nothing was
 * found for (Q10). Confident matches never show here; nothing here renames or moves a file.
 */
export function LocalMatchReview() {
  const matches = useLocalMatchesStore((s) => s.matches);
  const running = useLocalMatchesStore((s) => s.running);
  const choose = useLocalMatchesStore((s) => s.choose);
  const showToast = useUiStore((s) => s.showToast);
  const [open, setOpen] = useState(false);
  const [finding, setFinding] = useState<LocalMatch | null>(null);
  const waiting = matches.filter(needsReview);

  if (waiting.length === 0) {
    return running ? <p className="text-sm text-chrome-neutral-400">{getString("local_matches_working")}</p> : null;
  }
  return (
    <section className="surface-panel flex flex-col gap-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-chrome-neutral-100">
            {getString("local_matches_title")}
            <span className="rounded-md bg-surface-container-high px-1.5 py-0.5 text-xs font-medium tabular-nums text-chrome-neutral-300">
              {getPlural("local_matches_review_count", waiting.length)}
            </span>
          </h2>
          <p className="mt-1 text-xs text-chrome-neutral-400">{getString("local_matches_subtitle")}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {getString(open ? "local_matches_hide" : "local_matches_show")}
          <ChevronDown size={16} className={`transition-transform duration-200 ease-out ${open ? "rotate-180" : ""}`} />
        </Button>
      </div>
      {open && (
        <ul className="flex flex-col gap-2">
          {waiting.map((match) => (
            <MatchRow key={match.fileId} match={match} onFind={() => setFinding(match)} />
          ))}
        </ul>
      )}
      {finding && (
        <LocalMatchSearchDialog
          match={finding}
          onClose={() => setFinding(null)}
          onChoose={(choice) => {
            setFinding(null);
            choose(finding.fileId, choice).catch((error) => {
              console.error("Failed to save a local file match", error);
              showToast({ variant: "error", message: getString("local_matches_save_failed") });
            });
          }}
        />
      )}
    </section>
  );
}

import { Dices, ExternalLink, Film } from "lucide-react";

import type { TitleFacts } from "../../../lib/api/titleFacts";
import type { TitleGenre, WatchProvider } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import type { PickCandidate } from "../../../lib/titles/pickForMe";
import { useImageFallback } from "../../../lib/useImageFallback";
import { Button } from "../../ui/Button";

interface PickResultProps {
  pick: PickCandidate;
  facts: TitleFacts | undefined;
  genres: TitleGenre[];
  /** The viewer's services that stream it. */
  on: WatchProvider[];
  onOpen: () => void;
  onAgain: () => void;
}

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? getString("titles_pick_hours_minutes", hours, minutes % 60) : getString("titles_runtime_minutes", minutes);
}

/** The title Pick for me chose, with what it is and where you can watch it. */
export function PickResult({ pick, facts, genres, on, onOpen, onAgain }: PickResultProps) {
  const { src, onError } = useImageFallback([pick.poster]);
  const genreNames = (facts?.genres ?? []).flatMap((id) => genres.find((g) => g.id === id)?.name ?? []).slice(0, 3);
  const details = [
    facts?.runtime ? (pick.kind === "tv" ? getString("titles_pick_episode_length", duration(facts.runtime)) : duration(facts.runtime)) : null,
    genreNames.length > 0 ? genreNames.join(", ") : null,
    facts?.score ? getString("titles_pick_score", facts.score.toFixed(1)) : null,
  ].filter(Boolean);
  return (
    <div className="flex gap-4 rounded-2xl bg-surface-container p-4">
      <div className="grid aspect-[2/3] w-28 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-container-high text-chrome-neutral-500">
        {src ? <img src={src} alt="" onError={onError} className="h-full w-full object-cover" /> : <Film size={24} aria-hidden />}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 dir="auto" className="text-xl font-semibold text-chrome-neutral-100">
          {pick.title}
          {pick.year ? <span className="ms-2 font-normal text-chrome-neutral-400">({pick.year})</span> : null}
        </h3>
        {details.length > 0 && <p className="text-sm text-chrome-neutral-400">{details.join(" · ")}</p>}
        {on.length > 0 && <p className="text-sm text-primary">{getString("titles_pick_on", on.map((p) => p.name).join(", "))}</p>}
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          <Button type="button" variant="primary" size="sm" onClick={onOpen}>
            <ExternalLink size={14} />
            {getString("titles_pick_open")}
          </Button>
          <Button type="button" variant="tonal" size="sm" onClick={onAgain}>
            <Dices size={14} />
            {getString("titles_pick_again")}
          </Button>
        </div>
      </div>
    </div>
  );
}

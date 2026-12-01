import type { ReactNode } from "react";
import { CircleCheck, Circle, Play, Tv } from "lucide-react";

import type { Episode } from "../../lib/api/titles";
import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { formatAirDate } from "../../lib/titles/format";
import { useImageFallback } from "../../lib/useImageFallback";

function Still({ src, percent }: { src: string | null; percent: number }) {
  const { src: displaySrc, onError } = useImageFallback([src]);
  return (
    <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-xl bg-surface-container-high sm:w-44">
      {displaySrc ? (
        <img src={displaySrc} alt="" loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
          <Tv className="h-6 w-6" />
        </div>
      )}
      {percent > 0 ? (
        <span className="absolute inset-x-0 bottom-0 h-1 bg-chrome-white/30" aria-hidden="true">
          <span className="block h-full bg-primary" style={{ width: `${Math.min(100, percent)}%` }} />
        </span>
      ) : null}
    </div>
  );
}

interface EpisodeListProps {
  episodes: Episode[];
  watched: ReadonlySet<string>;
  /** How far into each started episode, 0 to 100, by id. */
  progress: ReadonlyMap<string, number>;
  onToggle: (episode: Episode) => void;
  onPlay: (episode: Episode) => void;
  /** An extra button before Play, such as the episode's download. */
  extraAction?: (episode: Episode) => ReactNode;
}

export function EpisodeList({ episodes, watched, progress, onToggle, onPlay, extraAction }: EpisodeListProps) {
  return (
    <ol className="flex flex-col gap-2">
      {episodes.map((episode) => {
        const done = watched.has(episode.id);
        const meta = joinIsolated([
          formatAirDate(episode.airDate),
          episode.runtimeMin ? getString("titles_runtime_minutes", episode.runtimeMin) : null,
        ]);
        return (
          <li key={episode.id} className="surface-panel flex items-start gap-4 rounded-2xl p-3">
            <Still src={episode.still} percent={progress.get(episode.id) ?? 0} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-chrome-neutral-100">
                <span className="tabular-nums text-chrome-neutral-400">{episode.number}. </span>
                <bdi>{episode.name || getString("titles_episode_number", episode.number)}</bdi>
              </p>
              {meta ? <p className="mt-0.5 text-xs tabular-nums text-chrome-neutral-400">{meta}</p> : null}
              {episode.overview ? (
                <p dir="auto" className="mt-1 line-clamp-2 text-sm text-chrome-neutral-400">{episode.overview}</p>
              ) : null}
            </div>
            {extraAction?.(episode)}
            <button
              type="button"
              aria-label={getString("titles_play_episode", episode.number)}
              title={getString("titles_play")}
              onClick={() => onPlay(episode)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Play className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-pressed={done}
              aria-label={getString(done ? "titles_mark_unwatched" : "titles_mark_watched")}
              title={getString(done ? "titles_mark_unwatched" : "titles_mark_watched")}
              onClick={() => onToggle(episode)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {done ? <CircleCheck className="h-5 w-5 text-primary" /> : <Circle className="h-5 w-5" />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

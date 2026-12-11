import { useMemo, useRef } from "react";

import type { EpisodeRating, ShowDetails } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { useNearViewport } from "../../../lib/nearViewport";
import { FEW_VOTES, formatRating, RATING_STEPS, ratingTone } from "../../../lib/titles/ratingScale";
import { useSpoilerGuard } from "../../../lib/titles/spoilers";
import { useEpisodeRatings } from "../../../lib/titles/useTitles";
import { titleKey, useTitlesStore, watchedIds } from "../../../store/useTitlesStore";
import { SkeletonLoader } from "../../ui/SkeletonLoader";

const CELL = "grid h-8 w-11 shrink-0 place-items-center rounded-md text-xs font-semibold tabular-nums";
const UNSURE = "bg-surface-container-high text-chrome-neutral-400 outline-dashed outline-1 -outline-offset-1 outline-outline-variant";

/**
 * TMDB's rating for every aired episode, a row per season, so a show's high and low points show
 * at a glance. Loads once the section nears the screen. A cell opens its episode in the list.
 */
export function EpisodeRatings({ id, show, onOpen }: { id: string; show: ShowDetails; onOpen: (season: number, episode: number) => void }) {
  const ref = useRef<HTMLElement>(null);
  const near = useNearViewport(ref, true);
  const seasons = useMemo(() => show.seasons.map((s) => s.number).filter((n) => n > 0), [show.seasons]);
  const ratings = useEpisodeRatings(show.tmdb, seasons, near && seasons.length > 0);
  const rows = useTitlesStore((s) => s.progress[titleKey("tv", show.tmdb)]);
  const watched = useMemo(() => watchedIds(rows), [rows]);
  const isHidden = useSpoilerGuard();
  const data = ratings.data ?? null;
  const rated = data?.some((season) => season.episodes.some((e) => e.rating !== null)) ?? false;

  const label = (season: number, episode: EpisodeRating) => {
    const name = isHidden(episode.id, watched.has(episode.id)) ? getString("titles_episode_number", episode.number) : episode.name;
    const score = episode.rating === null ? getString("titles_ratings_unrated") : formatRating(episode.rating);
    return getString("titles_ratings_cell", season, episode.number, name || getString("titles_episode_number", episode.number), score, episode.votes);
  };

  return (
    <section ref={ref} id={id} className="flex scroll-mt-28 flex-col gap-4">
      <h2 className="text-lg font-bold tracking-tight text-chrome-neutral-100">{getString("titles_section_ratings")}</h2>
      {!data ? (
        ratings.error ? (
          <p className="text-sm text-chrome-neutral-400">{getString("titles_ratings_failed")}</p>
        ) : (
          <SkeletonLoader className="h-32 rounded-2xl" />
        )
      ) : !rated ? (
        <p className="text-sm text-chrome-neutral-400">{getString("titles_ratings_none")}</p>
      ) : (
        <div className="surface-panel flex flex-col gap-4 rounded-2xl p-4">
          <div className="overflow-x-auto pb-1" dir="ltr">
            <div className="flex w-max flex-col gap-1">
              {data.map((season) => (
                <div key={season.number} className="flex items-center gap-1">
                  <span className="w-10 shrink-0 text-xs font-semibold text-chrome-neutral-400">{getString("titles_ratings_season_short", season.number)}</span>
                  <span
                    title={getString("titles_ratings_average")}
                    className={`${CELL} me-2 bg-surface-container-highest text-chrome-neutral-100`}
                  >
                    {season.average === null ? "–" : formatRating(season.average)}
                  </span>
                  {season.episodes.map((episode) => {
                    const text = label(season.number, episode);
                    const unsure = episode.rating === null || episode.votes < FEW_VOTES;
                    return (
                      <button
                        key={episode.id}
                        type="button"
                        title={text}
                        aria-label={text}
                        onClick={() => onOpen(season.number, episode.number)}
                        className={`${CELL} ${unsure ? UNSURE : ratingTone(episode.rating!)} transition-transform duration-150 ease-out hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
                      >
                        {episode.rating === null ? "·" : formatRating(episode.rating)}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-chrome-neutral-400">
            {RATING_STEPS.map((step, i) => (
              <span key={step} className="flex items-center gap-1.5">
                <span className={`h-3.5 w-3.5 rounded ${ratingTone(step)}`} aria-hidden="true" />
                {i === RATING_STEPS.length - 1 ? getString("titles_ratings_below", formatRating(RATING_STEPS[i - 1] ?? 0)) : `${formatRating(step)}+`}
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className={`h-3.5 w-3.5 rounded ${UNSURE}`} aria-hidden="true" />
              {getString("titles_ratings_few_votes", FEW_VOTES)}
            </span>
            <span className="ms-auto">{getString("titles_ratings_source")}</span>
          </div>
        </div>
      )}
    </section>
  );
}

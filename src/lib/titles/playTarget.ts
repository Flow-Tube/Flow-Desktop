import type { ShowDetails, TitleProgress } from "../api/titles";
import { episodeId } from "../titleId";
import { resumeAtSec } from "./resume";

/** The episode a show's Play button starts, and whether it picks up where it was left. */
export interface PlayTarget {
  mediaId: string;
  season: number;
  episode: number;
  resume: boolean;
}

type Show = Pick<ShowDetails, "tmdb" | "seasons" | "nextEpisode">;

const FINISHED_SHARE = 0.95;

function finished(row: TitleProgress): boolean {
  return row.watched || (row.durationMs > 0 && row.positionMs >= row.durationMs * FINISHED_SHARE);
}

/** Regular seasons with episodes, in order. */
function regularSeasons(show: Show) {
  return show.seasons.filter((s) => s.number > 0 && s.episodeCount > 0).sort((a, b) => a.number - b.number);
}

/** The episode after one, by the seasons' episode counts; `null` after the last. */
function after(show: Show, season: number, episode: number): { season: number; episode: number } | null {
  const seasons = regularSeasons(show);
  const current = seasons.find((s) => s.number === season);
  if (current && episode < current.episodeCount) return { season, episode: episode + 1 };
  const next = seasons.find((s) => s.number > season);
  return next ? { season: next.number, episode: 1 } : null;
}

function notAired(show: Show, at: { season: number; episode: number }): boolean {
  const next = show.nextEpisode;
  return !!next && (at.season > next.season || (at.season === next.season && at.episode >= next.episode));
}

function target(show: Show, season: number, episode: number, row: TitleProgress | undefined): PlayTarget {
  return { mediaId: episodeId(show.tmdb, season, episode), season, episode, resume: resumeAtSec(row) > 0 };
}

/**
 * What a show's Play button, the hero and continue watching start: the episode left part way, else
 * the aired episode after the last one finished, else the first episode. Specials are skipped.
 */
export function playTarget(show: Show, rows: TitleProgress[]): PlayTarget | null {
  const first = regularSeasons(show)[0];
  const opening = first ? target(show, first.number, 1, undefined) : null;
  const played = rows
    .filter((r) => (r.season ?? 0) > 0 && r.episode !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt || (b.season ?? 0) - (a.season ?? 0) || (b.episode ?? 0) - (a.episode ?? 0));
  const latest = played[0];
  if (!latest || latest.season === null || latest.episode === null) return opening;
  if (!finished(latest)) return target(show, latest.season, latest.episode, latest);
  const watched = new Set(rows.filter(finished).map((r) => r.mediaId));
  let at = after(show, latest.season, latest.episode);
  // Episodes already watched some other way are passed over.
  while (at && watched.has(episodeId(show.tmdb, at.season, at.episode))) at = after(show, at.season, at.episode);
  if (!at || notAired(show, at)) return opening;
  return target(show, at.season, at.episode, undefined);
}

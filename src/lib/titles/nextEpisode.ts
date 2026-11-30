import { getSeason, getShow, type Episode } from "../api/titles";
import { episodeId } from "../titleId";

export interface NextEpisode {
  mediaId: string;
  season: number;
  episode: Episode;
}

function aired(episode: Episode, today: string): boolean {
  return !episode.airDate || episode.airDate <= today;
}

/** The episode after this one that has aired: the rest of the season, then the next regular season. */
export async function nextEpisodeOf(show: number, season: number, number: number): Promise<NextEpisode | null> {
  const today = new Date().toISOString().slice(0, 10);
  const current = await getSeason(show, season);
  const after = current.episodes.find((e) => e.number > number);
  if (after) return aired(after, today) ? { mediaId: episodeId(show, season, after.number), season, episode: after } : null;
  if (season === 0) return null;
  const details = await getShow(show);
  const nextSeason = details.seasons
    .filter((s) => s.number > season && s.episodeCount > 0)
    .sort((a, b) => a.number - b.number)[0];
  if (!nextSeason) return null;
  const first = (await getSeason(show, nextSeason.number)).episodes[0];
  return first && aired(first, today) ? { mediaId: episodeId(show, nextSeason.number, first.number), season: nextSeason.number, episode: first } : null;
}

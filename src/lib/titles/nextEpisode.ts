import { getEpisodeFlags, getSeason, getShow, type Episode, type Season } from "../api/titles";
import { episodeId } from "../titleId";

export interface NextEpisode {
  mediaId: string;
  season: number;
  episode: Episode;
}

function aired(episode: Episode, today: string): boolean {
  return !episode.airDate || episode.airDate <= today;
}

async function fillerIn(show: number, season: number, skipFiller: boolean): Promise<ReadonlySet<string>> {
  if (!skipFiller) return new Set();
  const flags = await getEpisodeFlags(show, season).catch(() => ({}));
  return new Set(Object.entries(flags).filter(([, flag]) => flag === "filler").map(([id]) => id));
}

/**
 * The episode after this one that has aired: the rest of the season, then the next regular season.
 * With `skipFiller`, anime filler episodes are passed over.
 */
export async function nextEpisodeOf(show: number, season: number, number: number, skipFiller = false): Promise<NextEpisode | null> {
  const today = new Date().toISOString().slice(0, 10);
  let current: Season = await getSeason(show, season);
  let after: number | null = number;
  let filler = await fillerIn(show, season, skipFiller);
  for (;;) {
    const from: number | null = after;
    const next: Episode | undefined = from === null ? current.episodes[0] : current.episodes.find((e) => e.number > from);
    if (next) {
      if (!aired(next, today)) return null;
      if (!filler.has(next.id)) return { mediaId: episodeId(show, current.number, next.number), season: current.number, episode: next };
      after = next.number;
      continue;
    }
    if (current.number === 0) return null;
    const details = await getShow(show);
    const passed = current.number;
    const nextSeason = details.seasons.filter((s) => s.number > passed && s.episodeCount > 0).sort((a, b) => a.number - b.number)[0];
    if (!nextSeason) return null;
    current = await getSeason(show, nextSeason.number);
    filler = await fillerIn(show, nextSeason.number, skipFiller);
    after = null;
  }
}

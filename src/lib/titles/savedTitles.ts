import type { SavedTitle } from "../api/titleDownloads";
import type { Episode } from "../api/titles";
import { getString } from "../i18n/index";
import type { WatchRequest } from "../../store/useTitleWatchStore";

function details(saved: SavedTitle): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(saved.detailsJson || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown) => (typeof value === "string" ? value : null);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** A saved episode as the episode list draws it, from what was kept with the download alone. */
export function savedEpisode(saved: SavedTitle): Episode {
  const kept = details(saved);
  const number = saved.episode ?? count(kept.episode) ?? 0;
  return {
    id: saved.mediaId,
    number,
    name: saved.episodeName ?? "",
    overview: text(kept.overview) ?? "",
    still: saved.stillUrl,
    airDate: text(kept.airDate),
    runtimeMin: count(kept.runtimeMin),
  };
}

export interface SavedSeason {
  season: number;
  episodes: SavedTitle[];
}

/** A show's saved episodes by season, in watching order. */
export function savedSeasons(episodes: SavedTitle[]): SavedSeason[] {
  const seasons = new Map<number, SavedTitle[]>();
  for (const episode of episodes) {
    const season = episode.season ?? 0;
    seasons.set(season, [...(seasons.get(season) ?? []), episode]);
  }
  return [...seasons.entries()]
    .sort(([a], [b]) => a - b)
    .map(([season, list]) => ({ season, episodes: [...list].sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0)) }));
}

/** The first saved episode not yet watched, in watching order; the first one once all are. */
export function nextSavedEpisode(episodes: SavedTitle[], watched: ReadonlySet<string>): SavedTitle | null {
  const ordered = savedSeasons(episodes).flatMap((season) => season.episodes);
  return ordered.find((episode) => !watched.has(episode.mediaId)) ?? ordered[0] ?? null;
}

/** What plays a saved movie or episode, from the saved row alone, so it starts without the network. */
export function savedPlayRequest(saved: SavedTitle): WatchRequest {
  if (saved.kind === "movie") {
    return { mediaId: saved.mediaId, kind: "movie", tmdb: saved.tmdbId, title: saved.title, detail: saved.year ? String(saved.year) : null, episode: null };
  }
  const episode = savedEpisode(saved);
  const season = saved.season ?? 0;
  return {
    mediaId: saved.mediaId,
    kind: "tv",
    tmdb: saved.tmdbId,
    title: saved.title,
    detail: getString("titles_episode_detail", season, episode.number, episode.name || getString("titles_episode_number", episode.number)),
    episode: { season, number: episode.number },
  };
}

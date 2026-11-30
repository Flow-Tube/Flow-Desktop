import type { ContinueItem, MovieDetails, ShowDetails, TitleKind, TitleProgress } from "../api/titles";
import { getString } from "../i18n/index";
import { episodeId } from "../titleId";
import type { WatchRequest } from "../../store/useTitleWatchStore";
import { continueLine, episodeLabel } from "./continueCard";
import { playTarget } from "./playTarget";
import { resumeAtSec } from "./resume";

interface Playable {
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  /** A show's first regular season. */
  firstSeason: number | null;
}

/** What Play starts for a title and what its button says: the continue watching card when there is one. */
export function titlePlay(title: Playable, item: ContinueItem | undefined): { request: WatchRequest; label: string } | null {
  if (item) {
    const episode = episodeLabel(item);
    const started = !item.upNext && item.positionMs > 0;
    const label = episode
      ? getString(started ? "titles_resume_episode" : "titles_play_named", episode)
      : getString(started ? "titles_resume" : "titles_play");
    return {
      label,
      request: {
        mediaId: item.mediaId,
        kind: title.kind,
        tmdb: title.tmdb,
        title: title.title,
        detail: episode ? continueLine(item) : null,
        episode: item.season !== null && item.episode !== null ? { season: item.season, number: item.episode } : null,
      },
    };
  }
  if (title.kind === "movie") {
    return {
      label: getString("titles_play"),
      request: { mediaId: `title:m${title.tmdb}`, kind: "movie", tmdb: title.tmdb, title: title.title, detail: title.year ? String(title.year) : null, episode: null },
    };
  }
  if (title.firstSeason === null) return null;
  const episode = getString("titles_episode_short", title.firstSeason, 1);
  return {
    label: getString("titles_play_named", episode),
    request: {
      mediaId: episodeId(title.tmdb, title.firstSeason, 1),
      kind: "tv",
      tmdb: title.tmdb,
      title: title.title,
      detail: episode,
      episode: { season: title.firstSeason, number: 1 },
    },
  };
}

/** A movie's Play button on its page: resumes from its saved position. */
export function moviePlay(movie: Pick<MovieDetails, "tmdb" | "title" | "year">, rows: TitleProgress[] | undefined): { request: WatchRequest; label: string } {
  const mediaId = `title:m${movie.tmdb}`;
  const resume = resumeAtSec(rows?.find((row) => row.mediaId === mediaId)) > 0;
  return {
    label: getString(resume ? "titles_resume" : "titles_play"),
    request: { mediaId, kind: "movie", tmdb: movie.tmdb, title: movie.title, detail: movie.year ? String(movie.year) : null, episode: null },
  };
}

/** A show's Play button on its page, by the play rule over what was watched. */
export function showPlay(show: Pick<ShowDetails, "tmdb" | "title" | "seasons" | "nextEpisode">, rows: TitleProgress[] | undefined): { request: WatchRequest; label: string } | null {
  const target = playTarget(show, rows ?? []);
  if (!target) return null;
  const episode = getString("titles_episode_short", target.season, target.episode);
  return {
    label: getString(target.resume ? "titles_resume_episode" : "titles_play_named", episode),
    request: {
      mediaId: target.mediaId,
      kind: "tv",
      tmdb: show.tmdb,
      title: show.title,
      detail: episode,
      episode: { season: target.season, number: target.episode },
    },
  };
}

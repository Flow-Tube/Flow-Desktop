import type { ContinueItem, TitleKind } from "../api/titles";
import { getString } from "../i18n/index";
import { episodeId } from "../titleId";
import type { WatchRequest } from "../../store/useTitleWatchStore";
import { continueLine, episodeLabel } from "./continueCard";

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
      ? getString(started ? "titles_resume_episode" : "titles_play_episode", episode)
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
    label: getString("titles_play_episode", episode),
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

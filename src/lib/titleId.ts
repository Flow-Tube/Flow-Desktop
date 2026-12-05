/**
 * Movie, show and episode ids (`title:m603`, `title:t1399`, `title:e1399:1:1`). They never name a
 * YouTube video, so YouTube lookups, sync, history and the recommenders must skip them, as they
 * skip local files. Mirrors `titles::id` in the backend.
 */
import { isLocalMediaId } from "./localMediaId";

export function isTitleId(id: string | null | undefined): boolean {
  return !!id && id.startsWith("title:");
}

/** Local files and titles: anything that isn't a YouTube or YouTube Music id. */
export function isNonYoutubeId(id: string | null | undefined): boolean {
  return isTitleId(id) || isLocalMediaId(id);
}

export function episodeId(show: number, season: number, episode: number): string {
  return `title:e${show}:${season}:${episode}`;
}

/** The show, season and episode of an episode id; `null` for anything else. */
export function parseEpisodeId(id: string): { show: number; season: number; episode: number } | null {
  const match = /^title:e(\d+):(\d+):(\d+)$/.exec(id);
  return match ? { show: Number(match[1]), season: Number(match[2]), episode: Number(match[3]) } : null;
}

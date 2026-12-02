import type { Episode, MovieDetails, ShowDetails } from "../api/titles";
import type { TitleDownloadInfo, TitleDownloadRequest } from "../api/titleDownloads";
import { primaryLanguage } from "./mediaLanguage";
import type { SearchOptions } from "./useSearchOptions";

/** A movie or episode to download, with what its download keeps for offline use. */
export interface DownloadTarget {
  mediaId: string;
  info: TitleDownloadInfo;
  /** The episode line under the show's name, for the dialog. */
  detail: string | null;
  /** The playing stream, when the player asked: saved as it is, with no search. */
  pick?: { resolveId: string; streamId: number } | null;
  /** The audio language the player is playing, the dialog's first choice. */
  audio?: string | null;
}

export function movieTarget(movie: MovieDetails): DownloadTarget {
  return {
    mediaId: movie.id,
    detail: null,
    info: {
      title: movie.title,
      year: movie.year,
      poster: movie.poster,
      still: movie.backdrop,
      details: {
        overview: movie.overview,
        runtimeMin: movie.runtimeMin,
        genres: movie.genres,
        rating: movie.rating,
        certification: movie.certification,
      },
    },
  };
}

export function episodeTarget(
  show: Pick<ShowDetails, "title" | "year" | "poster">,
  season: number,
  episode: Episode,
  detail: string,
): DownloadTarget {
  return {
    mediaId: episode.id,
    detail,
    info: {
      title: show.title,
      episodeName: episode.name || null,
      year: show.year,
      poster: show.poster,
      still: episode.still,
      details: {
        overview: episode.overview,
        runtimeMin: episode.runtimeMin,
        airDate: episode.airDate,
        season,
        episode: episode.number,
      },
    },
  };
}

export interface DownloadChoice {
  search: SearchOptions;
  maxHeight: number;
  /** Chosen in the dialog; the backend uses the viewer's usual languages when left out. */
  audioLangs?: string[] | null;
  subtitleLangs?: string[] | null;
  externalSubtitles?: Array<{ id: string; lang: string }>;
  folder: string | null;
  /** The stream to save, when one was chosen; otherwise the job finds the best match. */
  pick?: { resolveId: string; streamId: number } | null;
}

export function downloadRequest(target: DownloadTarget, choice: DownloadChoice): TitleDownloadRequest {
  return {
    mediaId: target.mediaId,
    info: target.info,
    search: choice.search,
    maxHeight: choice.maxHeight,
    pick: choice.pick ?? target.pick ?? null,
    audioLangs: choice.audioLangs ?? null,
    subtitleLangs: choice.subtitleLangs ?? null,
    externalSubtitles: choice.externalSubtitles ?? [],
    folder: choice.folder || null,
  };
}

/** The quality to start on: the tallest at or below the wanted height, else the smallest. */
export function defaultQuality(heights: number[], wanted: number): number | null {
  const sorted = [...heights].sort((a, b) => b - a);
  return sorted.find((height) => height <= wanted) ?? sorted[sorted.length - 1] ?? null;
}

/**
 * The audio language to start on: the one the player is playing, else the viewer's usual one,
 * else the first offered. Only one is saved, so a title downloads in the language it's watched in.
 */
export function defaultAudioLang(offered: string[], heard: string | null, preferred: string | null): string | null {
  const playing = primaryLanguage(heard);
  if (playing && offered.includes(playing)) return playing;
  return preferred ?? offered[0] ?? null;
}

/** Subtitle languages saved by default: the viewer's, then English, without repeats. */
export function defaultSubtitleLangs(viewer: string | null): string[] {
  const mine = (viewer ?? "").split("-")[0]!.toLowerCase();
  return [...new Set([mine, "en"].filter(Boolean))];
}

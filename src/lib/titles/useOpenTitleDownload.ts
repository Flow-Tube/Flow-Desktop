import { useCallback } from "react";

import { getMovie, getSeason, getShow } from "../api/titles";
import { getString } from "../i18n/index";
import { parseEpisodeId } from "../titleId";
import { episodeTarget, movieTarget, type DownloadTarget } from "./titleDownloadRequest";
import { useTitleDownloadDialogStore } from "../../store/useTitleDownloadDialogStore";
import { useUiStore } from "../../store/useUiStore";

/** The download target of a movie or episode id, from TMDB (cached). */
export async function targetForMedia(mediaId: string, tmdb: number): Promise<DownloadTarget> {
  const episode = parseEpisodeId(mediaId);
  if (!episode) return movieTarget(await getMovie(tmdb));
  const [show, season] = await Promise.all([getShow(episode.show), getSeason(episode.show, episode.season)]);
  const found = season.episodes.find((e) => e.number === episode.episode);
  if (!found) throw new Error("episode not found");
  const detail = getString("titles_episode_detail", episode.season, found.number, found.name || getString("titles_episode_number", found.number));
  return episodeTarget(show, episode.season, found, detail);
}

/**
 * Opens the download dialog for a movie or episode by id; `pick` saves a stream already playing,
 * and `audio` is the language heard in it.
 */
export function useOpenTitleDownload(): (
  mediaId: string,
  tmdb: number,
  pick?: { resolveId: string; streamId: number },
  audio?: string | null,
) => void {
  const open = useTitleDownloadDialogStore((s) => s.open);
  const showToast = useUiStore((s) => s.showToast);
  return useCallback(
    (mediaId, tmdb, pick, audio) => {
      targetForMedia(mediaId, tmdb)
        .then((target) => open({ kind: "one", target: { ...target, pick: pick ?? null, audio: audio ?? null } }))
        .catch(() => showToast({ variant: "error", message: getString("titles_download_start_failed") }));
    },
    [open, showToast],
  );
}

import { getEpisodeFlags, type Episode, type EpisodeFlag } from "../api/titles";
import { SETTINGS } from "../settings/schema";
import { useBoolPref } from "../usePreference";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useTitleQuery } from "./useTitleQuery";

export type EpisodeFlags = Readonly<Record<string, EpisodeFlag>>;

const NONE: EpisodeFlags = {};

/** The Hide filler switch: filler episodes leave lists, Up next and autoplay. */
export function useHideFiller() {
  return useBoolPref(SETTINGS.TITLES_HIDE_FILLER, false);
}

/** Hide filler, read outside React. */
export function hidesFiller(): boolean {
  return useAppSettingsStore.getState().values[SETTINGS.TITLES_HIDE_FILLER] === "true";
}

/** A season's filler and recap episodes; nothing for a show that isn't anime. */
export function useEpisodeFlags(show: number | null, season: number | null, anime: boolean): EpisodeFlags {
  const query = useTitleQuery(show && anime && season !== null ? `flags:${show}:${season}` : null, () => getEpisodeFlags(show ?? 0, season ?? 0));
  return query.data ?? NONE;
}

export function hasFiller(flags: EpisodeFlags): boolean {
  return Object.values(flags).includes("filler");
}

/** The episodes left once filler is hidden; the same list when nothing is. */
export function withoutFiller<T extends Pick<Episode, "id">>(episodes: T[], flags: EpisodeFlags, hide: boolean): T[] {
  if (!hide || !hasFiller(flags)) return episodes;
  return episodes.filter((episode) => flags[episode.id] !== "filler");
}

import {
  getAnilistStaff,
  getAnimeDetails,
  getAnimeWatchOrder,
  getBrands,
  getBrowseRows,
  getCollection,
  getCompany,
  getEpisodeRatings,
  getForYouRows,
  getHeroSlides,
  getMovie,
  getPerson,
  getSeason,
  getShow,
  getTitlesRecap,
  type BrowseGroup,
  type CompanyKind,
  type TitleKind,
} from "../api/titles";
import { useTitleQuery } from "./useTitleQuery";

/** A section's rows; nothing is asked while `enabled` is false. */
export function useBrowseRows(group: BrowseGroup, enabled: boolean) {
  return useTitleQuery(enabled ? `browse:${group}` : null, () => getBrowseRows(group));
}

export function useForYouRows() {
  return useTitleQuery("browse:forYou", getForYouRows);
}

export function useMovie(tmdb: number | null) {
  return useTitleQuery(tmdb ? `movie:${tmdb}` : null, () => getMovie(tmdb ?? 0));
}

export function useShow(tmdb: number | null) {
  return useTitleQuery(tmdb ? `tv:${tmdb}` : null, () => getShow(tmdb ?? 0));
}

export function useSeason(tmdb: number | null, season: number | null) {
  return useTitleQuery(tmdb && season !== null ? `season:${tmdb}:${season}` : null, () => getSeason(tmdb ?? 0, season ?? 0));
}

/** The ratings grid's data; nothing is asked until `enabled` (the section is in view). */
export function useEpisodeRatings(tmdb: number, seasons: number[], enabled: boolean) {
  return useTitleQuery(enabled ? `ratings:${tmdb}` : null, () => getEpisodeRatings(tmdb, seasons));
}

export function useHeroSlides() {
  return useTitleQuery("browse:hero", getHeroSlides);
}

export function useCollection(id: number | null) {
  return useTitleQuery(id ? `collection:${id}` : null, () => getCollection(id ?? 0));
}

/** AniList's extras for an anime; asks nothing for other titles. */
export function useAnimeDetails(kind: TitleKind, tmdb: number, anime: boolean) {
  return useTitleQuery(anime ? `anime:${kind}:${tmdb}` : null, () => getAnimeDetails(kind, tmdb));
}

export function useBrands() {
  return useTitleQuery("brands", getBrands);
}

/** The Movies & TV recap of "2026-11", "2026" or "all"; nothing is asked for `null`. */
export function useTitlesRecap(period: string | null) {
  return useTitleQuery(period ? `recap:${period}` : null, () => getTitlesRecap(period ?? ""));
}

export function useCompany(kind: CompanyKind, id: number | null) {
  return useTitleQuery(id ? `${kind}:${id}` : null, () => getCompany(kind, id ?? 0));
}

export function useAnimeWatchOrder(anilist: number | null) {
  return useTitleQuery(anilist ? `order:${anilist}` : null, () => getAnimeWatchOrder(anilist ?? 0));
}

export function usePerson(id: number | null) {
  return useTitleQuery(id ? `person:${id}` : null, () => getPerson(id ?? 0));
}

export function useAnilistStaff(id: number | null) {
  return useTitleQuery(id ? `staff:${id}` : null, () => getAnilistStaff(id ?? 0));
}

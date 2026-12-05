import type { TitleSearchFilters, TitleSummary } from "../api/titles";
import { APP_LOCALE, getString, type StringKey } from "../i18n/index";
import { enumWords } from "./titleFacts";

export type TitleSearchSort = "relevance" | "popularity" | "score" | "newest";

/** Original languages worth offering, most common on TMDB first. */
export const SEARCH_LANGUAGES = ["en", "ja", "ko", "zh", "hi", "es", "fr", "de", "it", "pt", "tr", "ar", "ru", "th"];

export function languageLabel(code: string): string {
  try {
    return new Intl.DisplayNames([APP_LOCALE], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Decades offered as release years: `from`/`to` inclusive, open at the ends. */
export const DECADES: Array<{ id: string; from: number | null; to: number | null }> = [
  { id: "2020s", from: 2020, to: null },
  { id: "2010s", from: 2010, to: 2019 },
  { id: "2000s", from: 2000, to: 2009 },
  { id: "1990s", from: 1990, to: 1999 },
  { id: "older", from: null, to: 1989 },
];
export const SCORE_STEPS = [6, 7, 8];
export const VOTE_STEPS = [100, 1_000, 10_000];
export const ANIME_FORMATS = ["TV", "MOVIE", "OVA", "ONA", "SPECIAL", "TV_SHORT"];
export const ANIME_STATUSES: Array<{ id: string; label: StringKey }> = [
  { id: "RELEASING", label: "titles_status_releasing" },
  { id: "FINISHED", label: "titles_status_finished" },
  { id: "NOT_YET_RELEASED", label: "titles_status_upcoming" },
];
export const ANIME_SEASONS: Array<{ id: string; label: StringKey }> = [
  { id: "WINTER", label: "titles_season_winter" },
  { id: "SPRING", label: "titles_season_spring" },
  { id: "SUMMER", label: "titles_season_summer" },
  { id: "FALL", label: "titles_season_fall" },
];
/** AniList's genres, without its adult ones. */
export const ANIME_GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mahou Shoujo", "Mecha", "Music", "Mystery",
  "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller",
];

export function decadeOf(filters: Pick<TitleSearchFilters, "yearFrom" | "yearTo">): string | null {
  return DECADES.find((d) => d.from === filters.yearFrom && d.to === filters.yearTo)?.id ?? null;
}

export function decadeLabel(id: string): string {
  return id === "older" ? getString("titles_filter_before_1990") : id;
}

const formatVotes = (n: number) => new Intl.NumberFormat(APP_LOCALE).format(n);

/** One switched-on filter, as a chip that turns it off. */
export interface ActiveFilter {
  key: string;
  label: string;
  without: (filters: TitleSearchFilters) => TitleSearchFilters;
}

/** The filters on, in the order the panel lists them; `genreName` names TMDB genre ids. */
export function activeTitleFilters(filters: TitleSearchFilters, genreName: (id: number) => string | undefined): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  const anime = filters.kind === "anime";
  if (anime) {
    for (const format of filters.formats) {
      out.push({ key: `f:${format}`, label: enumWords(format) ?? format, without: (f) => ({ ...f, formats: f.formats.filter((x) => x !== format) }) });
    }
    const status = ANIME_STATUSES.find((s) => s.id === filters.status);
    if (status) out.push({ key: "status", label: getString(status.label), without: (f) => ({ ...f, status: null }) });
    const season = ANIME_SEASONS.find((s) => s.id === filters.season);
    if (season) out.push({ key: "season", label: getString(season.label), without: (f) => ({ ...f, season: null }) });
    for (const genre of filters.animeGenres) {
      out.push({ key: `ag:${genre}`, label: genre, without: (f) => ({ ...f, animeGenres: f.animeGenres.filter((x) => x !== genre) }) });
    }
  } else {
    for (const id of filters.genres) {
      out.push({ key: `g:${id}`, label: genreName(id) ?? String(id), without: (f) => ({ ...f, genres: f.genres.filter((x) => x !== id) }) });
    }
  }
  const decade = decadeOf(filters);
  if (decade) out.push({ key: "years", label: decadeLabel(decade), without: (f) => ({ ...f, yearFrom: null, yearTo: null }) });
  if (filters.minRating !== null) {
    out.push({ key: "score", label: getString("titles_filter_rating_at_least", filters.minRating), without: (f) => ({ ...f, minRating: null }) });
  }
  if (!anime && filters.minVotes !== null) {
    out.push({ key: "votes", label: getString("titles_filter_votes_at_least", formatVotes(filters.minVotes)), without: (f) => ({ ...f, minVotes: null }) });
  }
  if (!anime && filters.language) {
    out.push({ key: "language", label: languageLabel(filters.language), without: (f) => ({ ...f, language: null }) });
  }
  return out;
}

export function hasFilters(filters: TitleSearchFilters): boolean {
  return activeTitleFilters(filters, () => undefined).length > 0;
}

/** Results in the chosen order; relevance and popularity keep the source's order (anime sorts there). */
export function sortTitles(items: TitleSummary[], sort: TitleSearchSort): TitleSummary[] {
  if (sort === "relevance" || sort === "popularity") return items;
  const sorted = [...items];
  if (sort === "score") sorted.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  else sorted.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  return sorted;
}

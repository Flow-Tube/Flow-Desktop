import type { TitleSearchFilters, TitleSummary } from "../api/titles";
import { APP_LOCALE } from "../i18n/index";

export type TitleSearchSort = "relevance" | "rating" | "newest";

/** Original languages worth offering, most common on TMDB first. */
export const SEARCH_LANGUAGES = ["en", "ja", "ko", "zh", "hi", "es", "fr", "de", "it", "pt", "tr", "ar", "ru", "th"];

export function languageLabel(code: string): string {
  try {
    return new Intl.DisplayNames([APP_LOCALE], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Years from this one back to 1920, newest first. */
export function searchYears(now = new Date()): number[] {
  const last = now.getFullYear() + 1;
  return Array.from({ length: last - 1920 + 1 }, (_, i) => last - i);
}

export function hasFilters(filters: TitleSearchFilters): boolean {
  return (
    filters.genres.length > 0 || filters.yearFrom !== null || filters.yearTo !== null || filters.minRating !== null || filters.language !== null
  );
}

/** Results in the chosen order; relevance keeps TMDB's. */
export function sortTitles(items: TitleSummary[], sort: TitleSearchSort): TitleSummary[] {
  if (sort === "relevance") return items;
  const sorted = [...items];
  if (sort === "rating") sorted.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  else sorted.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  return sorted;
}

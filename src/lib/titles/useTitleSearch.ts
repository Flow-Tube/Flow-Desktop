import { useEffect, useState } from "react";

import { searchTitles, suggestTitles, type PersonSummary, type TitleSearchFilters, type TitleSearchPage, type TitleSummary } from "../api/titles";
import { useDebounce } from "../useDebounce";
import { usePagedTitles } from "./usePagedTitles";

export const NO_FILTERS: TitleSearchFilters = {
  kind: "all",
  genres: [],
  yearFrom: null,
  yearTo: null,
  minRating: null,
  language: null,
  minVotes: null,
  formats: [],
  status: null,
  season: null,
  seasonYear: null,
  animeGenres: [],
  sort: null,
};

/** The Search page's Movies & TV results for `query` with `filters`, page by page. */
export function useTitleSearch(query: string, filters: TitleSearchFilters) {
  const q = query.trim();
  const key = q ? `${q}\u0000${JSON.stringify(filters)}` : null;
  const paged = usePagedTitles<TitleSearchPage>(key, (page) => searchTitles(q, filters, page));
  // People come with the first page; later pages repeat or thin them out.
  const [people, setPeople] = useState<PersonSummary[]>([]);
  useEffect(() => {
    if (paged.last?.page === 1) setPeople(paged.last.people);
    if (!key) setPeople([]);
  }, [paged.last, key]);
  return { ...paged, people };
}

/** Titles and people for the top bar while typing, once typing settles; empty while off. */
export function useTitleSuggestions(typed: string, enabled: boolean): { titles: TitleSummary[]; people: PersonSummary[] } {
  const query = useDebounce(enabled ? typed.trim() : "", 250);
  const [found, setFound] = useState<{ query: string; titles: TitleSummary[]; people: PersonSummary[] }>({ query: "", titles: [], people: [] });
  useEffect(() => {
    if (!query) return;
    let current = true;
    suggestTitles(query).then(
      (result) => current && setFound({ query, ...result }),
      () => current && setFound({ query, titles: [], people: [] }),
    );
    return () => {
      current = false;
    };
  }, [query]);
  return found.query === query && query ? found : { titles: [], people: [] };
}

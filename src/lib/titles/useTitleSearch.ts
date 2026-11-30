import { searchTitles, type SearchPage, type TitleSummary } from "../api/titles";
import type { BackendApiError } from "../api/errors";
import { useDebounce } from "../useDebounce";
import { usePagedTitles } from "./usePagedTitles";

export interface TitleSearch {
  /** The query the results are for, once typing settles; empty while there is none. */
  query: string;
  items: TitleSummary[];
  loading: boolean;
  error: BackendApiError | null;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

/** TMDB search results for what the user typed, page by page. */
export function useTitleSearch(typed: string): TitleSearch {
  const query = useDebounce(typed.trim(), 400);
  const paged = usePagedTitles<SearchPage>(query || null, (page) => searchTitles(query, page));
  return { query, ...paged };
}

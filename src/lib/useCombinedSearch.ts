import { useCallback, useEffect, useRef, useState } from 'react';
import { searchVideos } from './api/youtube';
import {
  getMusicSearchSummary,
  searchMusicContinuation,
  searchMusicTyped,
} from './api/music';
import { normalizeBackendError, type BackendApiError } from './api/errors';
import { useDebounce } from './useDebounce';
import {
  bucketMusicSections,
  dedupe,
  dedupeTopFromBuckets,
  emptyBucket,
  emptyResults,
  pickTopResult,
  videoSections,
  type CombinedSearchResults,
  type MusicBucket,
} from './searchResults';
import { DEFAULT_SEARCH_FILTER_STATE, MUSIC_ONLY_CATEGORIES, type SearchFilterState } from './searchFilterState';
import { searchContentType } from './searchFilterOptions';
import { useMusicEnabled } from './useMusicContent';
import type { PlaylistSummary, SearchFeature, ShortVideoSummary } from '../types/video';
import { learnFromSearch } from './api/recommendation';
import { recallSearch, rememberSearch } from './searchResultsCache';

export type { CombinedSearchResults, TopResult } from './searchResults';

// --- Public types ---------------------------------------------------------

/** Category chips shown in the control bar. */
export type SearchCategory =
  | 'all'
  | 'shorts'
  | 'videos'
  | 'songs'
  | 'albums'
  | 'playlists'
  | 'channels'
  | 'artists'
  | 'live'
  | 'movies'
  | 'podcasts'
  | 'episodes';

/** YouTube reorders by relevance or view count only; recency is the upload-date filter. */
export type SearchSortBy = 'relevance' | 'views';

export type SearchFeatureFilter = Exclude<SearchFeature, 'live'>;

/** YouTube honours this only for a signed-in account, so it is read against local history instead. */
export type SearchWatchState = 'any' | 'unwatched' | 'watched';

export interface AdvancedFilters {
  uploadDate: 'any' | 'hour' | 'today' | 'week' | 'month' | 'year';
  /** short = under 3 min, medium = 3 to 20 min, long = over 20 min. */
  duration: 'any' | 'short' | 'medium' | 'long';
  /** Every selected feature must hold. */
  features: SearchFeatureFilter[];
  watchState: SearchWatchState;
}

export interface UseCombinedSearchOptions {
  query: string;
  /** The tab and filters to start on, such as those kept with the page's history entry. */
  initialState?: SearchFilterState;
  debounceMs?: number;
  /** Off for words carried over from a Movies & TV search: FlowNeuro doesn't learn them. */
  learn?: boolean;
}

export interface UseCombinedSearchReturn {
  query: string;
  /** The music filters YouTube Music offers for this query, once known. */
  offeredMusicFilters: string[] | null;
  filterType: SearchCategory;
  setFilterType: (c: SearchCategory) => void;
  sortBy: SearchSortBy;
  setSortBy: (s: SearchSortBy) => void;
  filters: AdvancedFilters;
  setFilters: (f: AdvancedFilters) => void;
  /** Applies a whole set of filters at once, as running a past search does. */
  applyFilterState: (state: SearchFilterState) => void;
  results: CombinedSearchResults;
  /** The search runs as typed, after "Search instead for" on a corrected query. */
  exact: boolean;
  searchExactly: () => void;
  isLoading: boolean;
  /** The query or filters changed and their search hasn't been sent yet. */
  isSettling: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  error: string | null;
  /** The failure's `AppError` kind ("botCheckRequired", "rateLimited", "network", …). */
  errorKind: string | null;
  fetchNextPage: () => void;
  refetch: () => void;
}

// --- Pure helpers ---------------------------------------------------------

function mergeMusicBucket(
  base: CombinedSearchResults,
  category: SearchCategory,
  b: MusicBucket,
): CombinedSearchResults {
  switch (category) {
    case 'songs':
      return { ...base, songs: dedupe([...base.songs, ...b.songs], (s) => s.id) };
    case 'albums':
      return { ...base, albums: dedupe([...base.albums, ...b.albums], (a) => a.browseId) };
    case 'playlists':
      return { ...base, playlists: dedupe([...base.playlists, ...b.playlists], (p) => p.id) };
    case 'artists':
      return { ...base, artists: dedupe([...base.artists, ...b.artists], (a) => a.id) };
    case 'podcasts':
      return { ...base, podcasts: dedupe([...base.podcasts, ...b.podcasts], (p) => p.id) };
    case 'episodes':
      return { ...base, episodes: dedupe([...base.episodes, ...b.episodes], (e) => e.id) };
    default:
      return base;
  }
}

/** Map a category chip to a valid `search_music_typed` filter string. */
function categoryToMusicFilter(category: SearchCategory): string {
  switch (category) {
    case 'songs':
      return 'songs';
    case 'albums':
      return 'albums';
    case 'playlists':
      return 'community_playlists';
    case 'artists':
      return 'artists';
    case 'podcasts':
      return 'podcasts';
    case 'episodes':
      return 'episodes';
    default:
      return '';
  }
}

type FetchMode = 'reset' | 'next';

const FILTER_SETTLE_MS = 400;

// --- Hook -----------------------------------------------------------------

export function useCombinedSearch(
  options: UseCombinedSearchOptions,
): UseCombinedSearchReturn {
  const { query, initialState = DEFAULT_SEARCH_FILTER_STATE, debounceMs = 350, learn = true } = options;

  const [filterType, setFilterType] = useState<SearchCategory>(initialState.category);
  const [sortBy, setSortBy] = useState<SearchSortBy>(initialState.sortBy);
  const [filters, setFilters] = useState<AdvancedFilters>(initialState.filters);

  const [results, setResults] = useState<CombinedSearchResults>(emptyResults);
  // The request the results on screen answer, set in the same update, so they are cached together.
  const [resultsKey, setResultsKey] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingNextPage, setIsFetchingNextPage] = useState(false);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [failure, setFailure] = useState<BackendApiError | null>(null);
  const setError = useCallback((reason: unknown) => setFailure(reason === null ? null : normalizeBackendError(reason)), []);
  // The music filters YouTube Music offered, and the query it offered them for.
  const [offered, setOffered] = useState<{ query: string; filters: string[] } | null>(null);

  const debouncedQuery = useDebounce(query.trim(), debounceMs);
  // "Search instead for" applies to the query it was offered on; a new query is corrected again.
  const [exactQuery, setExactQuery] = useState<string | null>(null);
  const exact = exactQuery !== null && exactQuery === debouncedQuery;

  const seqRef = useRef(0);
  const lastRequestRef = useRef<string | null>(null);
  const ytTokenRef = useRef<string | null>(null);
  const musicContRef = useRef<string | null>(null);
  const queryRef = useRef(debouncedQuery);
  const filterRef = useRef(filterType);
  const sortRef = useRef(sortBy);
  const filtersRef = useRef(filters);
  const exactRef = useRef(exact);
  const hasNextRef = useRef(false);
  const learnedQueryRef = useRef<string | null>(null);
  const learnRef = useRef(learn);
  learnRef.current = learn;
  const fetchingRef = useRef(false);
  const musicEnabled = useMusicEnabled();
  const musicRef = useRef(musicEnabled);
  musicRef.current = musicEnabled;
  queryRef.current = debouncedQuery;
  filterRef.current = filterType;
  sortRef.current = sortBy;
  filtersRef.current = filters;
  exactRef.current = exact;

  const setNext = useCallback((v: boolean) => {
    hasNextRef.current = v;
    setHasNextPage(v);
  }, []);

  const execute = useCallback(
    async (mode: FetchMode, fromCache = false) => {
      const q = queryRef.current;
      const key = lastRequestRef.current;
      const music = musicRef.current;
      const category = !music && MUSIC_ONLY_CATEGORIES.has(filterRef.current) ? 'all' : filterRef.current;

      if (!q) {
        setResults(emptyResults());
        setNext(false);
        setError(null);
        return;
      }
      if (mode === 'next' && (fetchingRef.current || !hasNextRef.current)) return;

      const seq = ++seqRef.current;
      const alive = () => seq === seqRef.current;

      // Back to a search shows the pages it had loaded, without asking again (#912).
      const cached = mode === 'reset' && fromCache && key ? recallSearch(key) : null;
      if (cached) {
        ytTokenRef.current = cached.ytToken;
        musicContRef.current = cached.musicContinuation;
        fetchingRef.current = false;
        setResults(cached.results);
        setResultsKey(key);
        setNext(cached.hasNext);
        if (cached.offeredFilters) setOffered({ query: q, filters: cached.offeredFilters });
        setError(null);
        setIsLoading(false);
        setIsFetchingNextPage(false);
        return;
      }

      if (mode === 'reset' && learnRef.current && q !== learnedQueryRef.current && (category === 'all' || category === 'videos' || category === 'live')) {
        learnedQueryRef.current = q;
        void learnFromSearch(q).catch((err) => console.warn('Failed to learn from a search', err));
      }

      if (mode === 'reset') {
        setIsLoading(true);
        setError(null);
        setResults(emptyResults());
        setResultsKey(null);
        ytTokenRef.current = null;
        musicContRef.current = null;
        fetchingRef.current = false;
      } else {
        fetchingRef.current = true;
        setError(null);
        setIsFetchingNextPage(true);
      }

      let failed = false;
      try {
        if (category === 'all') {
          const [ytRes, musicRes] = await Promise.allSettled([
            searchVideos({ query: q, exact: exactRef.current }),
            music ? getMusicSearchSummary(q) : Promise.reject(new Error('Show Music is off')),
          ]);
          if (!alive()) return;

          const yt = ytRes.status === 'fulfilled' ? videoSections(ytRes.value) : null;
          const summaries = musicRes.status === 'fulfilled' ? musicRes.value.summaries : [];
          if (musicRes.status === 'fulfilled' && musicRes.value.filters?.length) {
            setOffered({ query: q, filters: musicRes.value.filters });
          }
          const bucket = bucketMusicSections(summaries);
          const channels = yt?.channels ?? [];

          // The "All" view is a bounded set of shelves — no infinite scroll.
          setNext(false);
          setResults(
            dedupeTopFromBuckets({
              ...emptyResults(),
              ...(yt ?? {}),
              topResult: pickTopResult(summaries, channels, bucket.artists),
              videos: (yt?.videos ?? []).filter((v) => !v.isLive),
              live: (yt?.videos ?? []).filter((v) => v.isLive),
              channels,
              ...bucket,
            }),
          );

          if (ytRes.status === 'rejected' && (!music || musicRes.status === 'rejected')) {
            setError(ytRes.reason);
          }
          return;
        }

        if (category === 'shorts') {
          const adv = filtersRef.current;
          const res = await searchVideos({
            query: q,
            pageToken: mode === 'next' ? ytTokenRef.current : null,
            sortBy: sortRef.current,
            uploadDate: adv.uploadDate,
            duration: adv.duration,
            contentType: 'shorts',
            features: adv.features,
            exact: exactRef.current,
          });
          if (!alive()) return;
          const page = videoSections(res);
          const found: ShortVideoSummary[] = [
            ...page.shorts,
            ...page.videos.map((video): ShortVideoSummary => ({ ...video, type: 'short' })),
          ];
          ytTokenRef.current = res.nextPageToken ?? null;
          setNext(Boolean(res.nextPageToken));
          setResults((prev) => ({
            ...(mode === 'next' ? prev : emptyResults()),
            correction: page.correction,
            shorts: dedupe([...(mode === 'next' ? prev.shorts : []), ...found], (v) => v.id),
          }));
          return;
        }

        if (category === 'videos' || category === 'live' || category === 'movies') {
          const isLive = category === 'live';
          const pageToken = mode === 'next' ? ytTokenRef.current : null;
          const adv = filtersRef.current;
          const res = await searchVideos({
            query: q,
            pageToken,
            sortBy: sortRef.current,
            uploadDate: adv.uploadDate,
            duration: adv.duration,
            contentType: searchContentType(category),
            features: isLive ? ['live', ...adv.features] : adv.features,
            exact: exactRef.current,
          });
          if (!alive()) return;

          ytTokenRef.current = res.nextPageToken ?? null;
          setNext(Boolean(res.nextPageToken));
          setResults((prev) => {
            if (mode === 'next') {
              const key = isLive ? 'live' : 'videos';
              const page = videoSections(res, {
                lastVideoId: prev[key][prev[key].length - 1]?.id ?? null,
                videoIds: new Set(prev[key].map((video) => video.id)),
                shortIds: new Set(prev.shorts.map((short) => short.id)),
              });
              return {
                ...prev,
                [key]: dedupe([...prev[key], ...page.videos], (v) => v.id),
                shorts: dedupe([...prev.shorts, ...page.shorts], (v) => v.id),
                shortsShelves: [...prev.shortsShelves, ...page.shortsShelves],
                shelves: [...prev.shelves, ...page.shelves],
                postShelves: [...prev.postShelves, ...page.postShelves],
              };
            }
            const page = videoSections(res);
            return isLive
              ? { ...emptyResults(), live: page.videos, correction: page.correction }
              : { ...emptyResults(), ...page };
          });
          return;
        }

        if (category === 'channels') {
          const res = await searchVideos({
            query: q,
            pageToken: mode === 'next' ? ytTokenRef.current : null,
            contentType: 'channel',
          });
          if (!alive()) return;
          const page = videoSections(res);
          ytTokenRef.current = res.nextPageToken ?? null;
          setNext(Boolean(res.nextPageToken));
          setResults((prev) => ({
            ...(mode === 'next' ? prev : emptyResults()),
            channels: dedupe([...(mode === 'next' ? prev.channels : []), ...page.channels], (c) => c.channelId),
          }));
          return;
        }

        // --- Music-backed categories (songs / albums / playlists / artists).
        if (mode === 'next') {
          const cont = musicContRef.current;
          if (!cont) {
            setNext(false);
            return;
          }
          const res = await searchMusicContinuation(cont);
          if (!alive()) return;
          musicContRef.current = res.continuation;
          setNext(Boolean(res.continuation));
          const b = bucketMusicSections(res.sections);
          setResults((prev) => mergeMusicBucket(prev, category, b));
          return;
        }

        if (category === 'playlists') {
          // Federated: YouTube Music's playlists and YouTube's.
          const [musicR, ytR] = await Promise.allSettled([
            music ? searchMusicTyped(q, categoryToMusicFilter(category)) : Promise.reject(new Error('Show Music is off')),
            searchVideos({ query: q, contentType: 'playlist' }),
          ]);
          if (!alive()) return;

          const b =
            musicR.status === 'fulfilled'
              ? bucketMusicSections(musicR.value.sections)
              : emptyBucket();
          const yt = ytR.status === 'fulfilled' ? videoSections(ytR.value) : null;
          musicContRef.current =
            musicR.status === 'fulfilled' ? musicR.value.continuation : null;
          setNext(Boolean(musicContRef.current));
          setResults(
            mergeMusicBucket(
              { ...emptyResults(), videoPlaylists: yt?.videoPlaylists ?? [] },
              category,
              b,
            ),
          );

          if ((!music || musicR.status === 'rejected') && ytR.status === 'rejected') {
            setError(ytR.reason);
          }
          return;
        }

        const res = await searchMusicTyped(q, categoryToMusicFilter(category));
        if (!alive()) return;
        if (res.filters?.length) setOffered({ query: q, filters: res.filters });
        musicContRef.current = res.continuation;
        setNext(Boolean(res.continuation));
        const b = bucketMusicSections(res.sections);
        setResults(mergeMusicBucket(emptyResults(), category, b));
      } catch (err) {
        failed = true;
        if (alive()) setError(err);
      } finally {
        if (alive()) {
          if (!failed) setResultsKey(key);
          setIsLoading(false);
          fetchingRef.current = false;
          setIsFetchingNextPage(false);
        }
      }
    },
    [setNext, setError],
  );

  // Filter clicks settle before searching, so picking three features sends one request, not three.
  const settledFilters = useDebounce(filters, FILTER_SETTLE_MS);
  const requestKey = JSON.stringify([
    debouncedQuery,
    filterType,
    sortBy,
    filters.uploadDate,
    filters.duration,
    [...filters.features].sort(),
    exact,
    musicEnabled,
  ]);
  const filtersKey = (f: AdvancedFilters) => JSON.stringify([f.uploadDate, f.duration, [...f.features].sort()]);
  const isSettling = query.trim() !== debouncedQuery || filtersKey(filters) !== filtersKey(settledFilters);
  useEffect(() => {
    // A past search restores its tab and filters together; the settled copy then catches up to
    // what already ran.
    // A new tab can arrive before its query settles. Never run it against the previous words.
    if (query.trim() !== debouncedQuery || requestKey === lastRequestRef.current) return;
    lastRequestRef.current = requestKey;
    void execute('reset', true);
    // `requestKey` is read, not watched, so a filter change waits for `settledFilters`.
  }, [query, debouncedQuery, filterType, sortBy, settledFilters, exact, musicEnabled, execute]);

  // Whatever has loaded, kept for Back. A failed load keeps what was cached before it.
  useEffect(() => {
    if (!resultsKey || isLoading || isFetchingNextPage || failure) return;
    rememberSearch(resultsKey, {
      results,
      ytToken: ytTokenRef.current,
      musicContinuation: musicContRef.current,
      hasNext: hasNextPage,
      offeredFilters: offered?.query === debouncedQuery ? offered.filters : null,
    });
  }, [resultsKey, results, isLoading, isFetchingNextPage, failure, hasNextPage, offered, debouncedQuery]);

  const fetchNextPage = useCallback(() => {
    void execute('next');
  }, [execute]);

  const refetch = useCallback(() => {
    void execute('reset');
  }, [execute]);


  const searchExactly = useCallback(() => setExactQuery(queryRef.current), []);

  const applyFilterState = useCallback((state: SearchFilterState) => {
    setFilterType(state.category);
    setSortBy(state.sortBy);
    setFilters(state.filters);
  }, []);

  return {
    query: debouncedQuery,
    offeredMusicFilters: offered?.query === debouncedQuery ? offered.filters : null,
    filterType,
    setFilterType,
    sortBy,
    setSortBy,
    filters,
    setFilters,
    applyFilterState,
    results,
    exact,
    searchExactly,
    isLoading,
    isSettling,
    isFetchingNextPage,
    hasNextPage,
    error: failure?.message ?? null,
    errorKind: failure?.kind ?? null,
    fetchNextPage,
    refetch,
  };
}

export type { PlaylistSummary };

export default useCombinedSearch;

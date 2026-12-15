import { useCallback, useEffect, useRef, useState } from 'react';
import { getExploreDestination, getExploreGrid, getExplorePage } from './api/youtube';
import { useBoolPref, usePreference } from './usePreference';
import { videosWithShorts } from './useShortsContent';
import { SETTINGS } from './settings/schema';
import { normalizeBackendError } from './api/errors';
import { useScrollPageToTop } from './useScrollContainer';
import type { StringKey } from './i18n/index';
import type {
  ExploreDestinationId,
  ExplorePage,
  ExploreShelf,
  ExploreTab,
  ExploreTarget,
  PlaylistSummary,
  VideoSummary,
} from '../types/video';

/** The destination a link to Explore asks for (`/explore?d=gaming`), if it is one. */
export function exploreDestinationFrom(value: string | null): ExploreDestinationId | undefined {
  return EXPLORE_DESTINATIONS.find((destination) => destination.id === value)?.id;
}

/** `regional`: YouTube offers the page only in some countries and sends it back empty elsewhere (#968). */
export const EXPLORE_DESTINATIONS: { id: ExploreDestinationId; labelKey: StringKey; regional?: boolean }[] = [
  { id: 'live', labelKey: 'explore_category_live' },
  { id: 'gaming', labelKey: 'explore_category_gaming' },
  { id: 'music', labelKey: 'explore_category_music' },
  { id: 'news', labelKey: 'explore_category_news' },
  { id: 'sports', labelKey: 'explore_category_sports' },
  { id: 'learning', labelKey: 'explore_category_learning' },
  { id: 'fashion', labelKey: 'explore_category_fashion' },
  { id: 'podcasts', labelKey: 'explore_category_podcasts', regional: true },
  { id: 'shopping', labelKey: 'explore_category_shopping', regional: true },
  { id: 'originals', labelKey: 'explore_category_originals' },
  { id: 'courses', labelKey: 'explore_category_courses', regional: true },
];

/** What an empty page says: a regional page that came back empty is not offered here, so retrying won't help. */
export function exploreEmptyKey(destination: ExploreDestinationId): StringKey {
  return EXPLORE_DESTINATIONS.find((entry) => entry.id === destination)?.regional
    ? 'explore_unavailable_here'
    : 'explore_empty_category';
}

const CACHE_TTL_MS = 10 * 60 * 1000;

/** Explore's shelves, each without its Shorts and none left empty when Shorts are hidden. */
export function shelvesWithShorts(shelves: ExploreShelf[], shortsEnabled: boolean): ExploreShelf[] {
  if (shortsEnabled) return shelves;
  return shelves
    .map((shelf) => ({ ...shelf, videos: videosWithShorts(shelf.videos, false), shorts: [] }))
    .filter((shelf) => shelf.videos.length > 0 || (shelf.playlists?.length ?? 0) > 0 || (shelf.games?.length ?? 0) > 0);
}

/** The playlist a shelf's "See all" names (`VL` + its id), which opens as a playlist, not a grid. */
export function seeAllPlaylistId(shelf: ExploreShelf): string | null {
  const browseId = shelf.more?.browseId;
  return browseId?.startsWith('VL') ? browseId.slice(2) : null;
}

/** What a failed Explore load says: being limited is nothing a refresh can fix, so it reads apart. */
export function exploreErrorKey(error: unknown): StringKey {
  return normalizeBackendError(error).kind === 'rateLimited' ? 'explore_rate_limited' : 'explore_load_error';
}

/** A shelf opened in full: its grid so far, and the token for more. */
export interface ExploreSeeAll {
  title: string;
  target: ExploreTarget;
  videos: VideoSummary[];
  playlists: PlaylistSummary[];
  continuation: string | null;
  loading: boolean;
}

const pageCache = new Map<string, { page: ExplorePage; at: number }>();

/**
 * Explore's destinations, as Flow for Android shows them: a destination's shelves, its category
 * tabs (News has several), and a shelf's full grid behind "See all", paged on demand.
 */
export function useExplore(initialDestination: ExploreDestinationId = 'live') {
  const [destination, setDestination] = useState<ExploreDestinationId>(initialDestination);
  const [tab, setTab] = useState<ExploreTab | null>(null);
  const [page, setPage] = useState<ExplorePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<StringKey | null>(null);
  const [seeAll, setSeeAll] = useState<ExploreSeeAll | null>(null);
  const [nonce, setNonce] = useState(0);
  const [region, setRegion] = usePreference(SETTINGS.TRENDING_REGION, 'US');
  const [showRegionPicker] = useBoolPref(SETTINGS.SHOW_REGION_PICKER_IN_EXPLORE, true);
  const requestRef = useRef(0);
  // The category bar stays pinned (#962), so a new page would otherwise open wherever the old one
  // was scrolled to.
  const scrollPageToTop = useScrollPageToTop();

  const key = `${destination}:${tab?.target.params ?? ''}:${region}`;

  useEffect(() => {
    const cached = pageCache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setPage(cached.page);
      setError(cached.page.shelves.length === 0 ? exploreEmptyKey(destination) : null);
      setLoading(false);
      return;
    }
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    (tab ? getExplorePage(tab.target, region) : getExploreDestination(destination, region))
      .then((next) => {
        if (request !== requestRef.current) return;
        pageCache.set(key, { page: next, at: Date.now() });
        setPage(next);
        setError(next.shelves.length === 0 ? exploreEmptyKey(destination) : null);
      })
      .catch((err) => {
        if (request !== requestRef.current) return;
        console.warn('Failed to load Explore', err);
        setPage(null);
        setError(exploreErrorKey(err));
      })
      .finally(() => {
        if (request === requestRef.current) setLoading(false);
      });
  }, [key, destination, tab, region, nonce]);

  const loadGrid = useCallback(
    (target: ExploreTarget, continuation: string | null) => {
      setSeeAll((current) => (current ? { ...current, loading: true } : current));
      getExploreGrid(continuation ? null : target, continuation, region)
        .then((grid) =>
          setSeeAll((current) =>
            current && current.target === target
              ? {
                  ...current,
                  videos: continuation ? [...current.videos, ...grid.videos] : grid.videos,
                  playlists: continuation ? [...current.playlists, ...(grid.playlists ?? [])] : (grid.playlists ?? []),
                  continuation: grid.continuation ?? null,
                  loading: false,
                }
              : current,
          ),
        )
        .catch((err) => {
          console.warn('Failed to load an Explore grid', err);
          setSeeAll((current) => (current && current.target === target ? { ...current, loading: false } : current));
        });
    },
    [region],
  );

  const openSeeAll = useCallback(
    (shelf: ExploreShelf) => {
      if (!shelf.more) return;
      setSeeAll({
        title: shelf.title,
        target: shelf.more,
        videos: shelf.videos,
        playlists: shelf.playlists ?? [],
        continuation: null,
        loading: true,
      });
      loadGrid(shelf.more, null);
      scrollPageToTop();
    },
    [loadGrid, scrollPageToTop],
  );

  const closeSeeAll = useCallback(() => {
    setSeeAll(null);
    scrollPageToTop();
  }, [scrollPageToTop]);

  const loadMoreSeeAll = useCallback(() => {
    if (seeAll && seeAll.continuation && !seeAll.loading) loadGrid(seeAll.target, seeAll.continuation);
  }, [seeAll, loadGrid]);

  const selectDestination = useCallback((id: ExploreDestinationId) => {
    setDestination(id);
    setTab(null);
    setSeeAll(null);
    scrollPageToTop();
  }, [scrollPageToTop]);

  const selectTab = useCallback((next: ExploreTab) => {
    setTab(next.selected ? null : next);
    setSeeAll(null);
    scrollPageToTop();
  }, [scrollPageToTop]);

  // A tab and a See all grid were read out of the old country's page, so a new country starts at
  // the destination itself.
  const selectRegion = useCallback(
    (next: string) => {
      setTab(null);
      setSeeAll(null);
      setRegion(next);
      scrollPageToTop();
    },
    [setRegion, scrollPageToTop],
  );

  const refresh = useCallback(() => {
    pageCache.delete(key);
    setNonce((value) => value + 1);
  }, [key]);

  return {
    destination,
    selectDestination,
    activeTabTitle: tab?.title ?? page?.tabs.find((t) => t.selected)?.title ?? null,
    selectTab,
    region,
    setRegion: selectRegion,
    showRegionPicker,
    page,
    loading,
    error,
    seeAll,
    openSeeAll,
    closeSeeAll,
    loadMoreSeeAll,
    refresh,
  };
}

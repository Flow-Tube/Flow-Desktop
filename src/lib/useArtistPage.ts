import { useCallback, useEffect, useRef, useState } from 'react';
import { getMusicArtistItems, getMusicArtistPage } from './api/music';
import { getBackendErrorMessage } from './api/errors';
import { latestRelease, type LatestRelease } from './latestRelease';
import type {
  AlbumItem,
  ArtistItem,
  ArtistPage,
  ArtistSection,
  MusicWatchTarget,
  PlaylistItem,
  SongItem,
  YTItem,
} from '../types/music';

export interface ArtistMoreEndpoint {
  browseId: string | null;
  params: string | null;
}

export interface ArtistHeader {
  id: string;
  title: string;
  thumbnail: string | null;
  subscriberCountText: string | null;
  monthlyListenerCount: string | null;
  isSubscribed: boolean;
}

/** A link out of the artist's bio, labelled by the text it covers. */
export interface ArtistAboutLink {
  label: string;
  url: string;
}

/** Collects non-empty artist metadata parts (subscribers, monthly listeners) for wrapped display. */
export function artistHeaderStats(
  subscriberCountText: string | null | undefined,
  monthlyListenerCount: string | null | undefined,
): string[] {
  return [subscriberCountText, monthlyListenerCount]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0);
}

/**
 * Strips stray unbalanced trailing `)` / `]` delimiters appended by YouTube's bio linkifier
 * when an artist bio wraps a URL in parentheses, while keeping balanced parentheses intact.
 */
export function sanitizeArtistAboutUrl(url: string): string {
  let trimmed = url.trim();
  while (trimmed.length > 0) {
    if (trimmed.endsWith(')')) {
      const opens = (trimmed.match(/\(/g) ?? []).length;
      const closes = (trimmed.match(/\)/g) ?? []).length;
      if (closes > opens) {
        trimmed = trimmed.slice(0, -1);
        continue;
      }
    }
    if (trimmed.endsWith(']')) {
      const opens = (trimmed.match(/\[/g) ?? []).length;
      const closes = (trimmed.match(/\]/g) ?? []).length;
      if (closes > opens) {
        trimmed = trimmed.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return trimmed;
}

/**
 * Produces a readable, compact label for an About link chip. Keeps human-readable link text
 * (like "Wikipedia") intact while stripping verbose schemes/prefixes from raw URLs.
 */
export function formatArtistAboutLinkLabel(link: ArtistAboutLink): string {
  const raw = link.label.trim();
  if (!/^https?:\/\//i.test(raw)) return raw;
  const cleanUrl = sanitizeArtistAboutUrl(link.url);
  try {
    const parsed = new URL(cleanUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    const path = decodeURIComponent(parsed.pathname).replace(/\/+$/, '');
    return path && path !== '/' ? `${host}${path}` : host;
  } catch {
    return sanitizeArtistAboutUrl(raw).replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
  }
}

export interface ArtistPageData {
  header: ArtistHeader;
  about: string | null;
  aboutLinks: ArtistAboutLink[];
  totalViews: number | null;
  shuffle: MusicWatchTarget | null;
  radio: MusicWatchTarget | null;
  topSongs: SongItem[];
  topSongsMore: ArtistMoreEndpoint | null;
  albums: AlbumItem[];
  albumsMore: ArtistMoreEndpoint | null;
  singles: AlbumItem[];
  singlesMore: ArtistMoreEndpoint | null;
  /** The newest release, when it is from this year or last. */
  latest: LatestRelease | null;
  videos: SongItem[];
  videosMore: ArtistMoreEndpoint | null;
  live: SongItem[];
  playlists: PlaylistItem[];
  related: ArtistItem[];
  featuredOn: PlaylistItem[];
}

type ItemOf<T extends YTItem['type']> = Extract<YTItem, { type: T }>;

const pick = <T extends YTItem['type']>(items: YTItem[], type: T): ItemOf<T>[] =>
  items.filter((i): i is ItemOf<T> => i.type === type);

const moreOf = (s: ArtistSection): ArtistMoreEndpoint | null =>
  s.moreEndpointBrowseId || s.moreEndpointParams
    ? { browseId: s.moreEndpointBrowseId, params: s.moreEndpointParams }
    : null;

export function segmentArtistPage(page: ArtistPage): ArtistPageData {
  const data: ArtistPageData = {
    header: {
      id: page.artist.id,
      title: page.artist.title,
      thumbnail: page.artist.thumbnail,
      subscriberCountText: page.subscriberCountText,
      monthlyListenerCount: page.monthlyListenerCount,
      isSubscribed: page.isSubscribed,
    },
    about: page.description?.trim() || null,
    aboutLinks: (page.descriptionLinks ?? [])
      .map((link) => ({
        label: (page.description ?? '').slice(link.start, link.end).trim(),
        url: sanitizeArtistAboutUrl(link.url),
      }))
      .filter((link) => link.label.length > 0 && link.url.length > 0),
    totalViews: page.totalViews ?? null,
    shuffle: page.shuffle ?? null,
    radio: page.radio ?? null,
    topSongs: [],
    topSongsMore: null,
    albums: [],
    albumsMore: null,
    singles: [],
    singlesMore: null,
    latest: null,
    videos: [],
    videosMore: null,
    live: [],
    playlists: [],
    related: [],
    featuredOn: [],
  };

  // Sections are told apart by the kind the backend read from their structure,
  // never by their titles, which are localised.
  for (const section of page.sections) {
    switch (section.kind) {
      case 'topSongs':
        if (data.topSongs.length) break;
        data.topSongs = pick(section.items, 'song');
        data.topSongsMore = moreOf(section);
        break;
      case 'albums':
        if (data.albums.length) break;
        data.albums = pick(section.items, 'album');
        data.albumsMore = moreOf(section);
        break;
      case 'singles':
        if (data.singles.length) break;
        data.singles = pick(section.items, 'album');
        data.singlesMore = moreOf(section);
        break;
      case 'videos':
        if (data.videos.length) break;
        data.videos = pick(section.items, 'song');
        data.videosMore = moreOf(section);
        break;
      case 'livePerformances':
        if (!data.live.length) data.live = pick(section.items, 'song');
        break;
      case 'artistPlaylists':
        if (!data.playlists.length) data.playlists = pick(section.items, 'playlist');
        break;
      case 'relatedArtists':
        if (!data.related.length) data.related = pick(section.items, 'artist');
        break;
      case 'featuredOn':
        if (!data.featuredOn.length) data.featuredOn = pick(section.items, 'playlist');
        break;
    }
  }

  data.latest = latestRelease(data.albums, data.singles, new Date().getFullYear());
  return data;
}

export function useArtistPage(browseId: string | undefined) {
  const [data, setData] = useState<ArtistPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);

  const load = useCallback(async () => {
    if (!browseId) {
      setLoading(false);
      setError(getBackendErrorMessage(new Error('missing artist id')));
      return;
    }
    const req = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await getMusicArtistPage(browseId);
      if (reqRef.current !== req) return;
      setData(segmentArtistPage(page));
    } catch (e) {
      if (reqRef.current === req) {
        setError(getBackendErrorMessage(e));
        setData(null);
      }
    } finally {
      if (reqRef.current === req) setLoading(false);
    }
  }, [browseId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, error, reload: load };
}

export function useArtistItems(browseId: string | undefined, params: string | undefined) {
  const [items, setItems] = useState<YTItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqRef = useRef(0);
  const contRef = useRef<string | null>(null);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    const req = ++reqRef.current;
    contRef.current = null;
    if (!browseId) {
      setItems([]);
      setError(getBackendErrorMessage(new Error('missing browse id')));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setItems([]);
    getMusicArtistItems(browseId, params ?? undefined)
      .then((res) => {
        if (reqRef.current !== req) return;
        setItems(res.items);
        contRef.current = res.continuation ?? null;
      })
      .catch((e) => {
        if (reqRef.current === req) setError(getBackendErrorMessage(e));
      })
      .finally(() => {
        if (reqRef.current === req) setLoading(false);
      });
  }, [browseId, params]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !contRef.current || !browseId) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const req = reqRef.current;
    try {
      const res = await getMusicArtistItems(browseId, params ?? undefined, contRef.current);
      if (reqRef.current !== req) return;
      contRef.current = res.continuation ?? null;
      setItems((prev) => [...prev, ...res.items]);
    } catch {
      contRef.current = null;
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [browseId, params]);

  return { items, loading, loadingMore, error, loadMore, hasMore: !!contRef.current };
}

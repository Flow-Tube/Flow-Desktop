import { useEffect, useRef, useState } from 'react';
import { getMusicHistory } from './api/db';
import {
  getDailyMixes,
  getHeavyRotation,
  getMusicPlaylistPage,
  getMusicRelatedTyped,
  getMusicTasteProfile,
  searchMusicTyped,
} from './api/music';
import { getString } from './i18n/index';
import { buildQuickPicks } from './musicQuickPicksBuilder';
import { dailyMixId, dailyMixRoute, expandDailyMix, localDayKey, writeCachedDailyMix } from './musicMixes';
import { pickForSession } from './musicFeedComposer';
import {
  MIN_SHELF_ITEMS,
  audioMusicOnly,
  trendingSongs,
  interleaveSimilar,
  ranked,
  recallArtist,
  relatedSongs,
  shuffled,
  takeUnused,
  toYTSong,
  ytItemId,
} from './musicRecall';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import type { MusicSeedArt, MusicTasteProfile, PlaylistItem, SongItem, YTItem } from '../types/music';
import type { WatchHistoryRecord } from '../types/db';

export interface PersonalSection {
  id: string;
  title: string;
  subtitle?: string;
  items: YTItem[];
  /** The whole header opens this route. */
  route?: string;
  seedArt?: MusicSeedArt;
  /** The header offers Play all over the section's songs. */
  playAll?: boolean;
  previews?: Record<string, SongItem[]>;
}

export interface MusicPersonalization {
  quickPicks: SongItem[];
  sections: PersonalSection[];
  loading: boolean;
  maturity: MusicTasteProfile['maturity'];
}

const HISTORY_SEED_LIMIT = 50;

// --- Artist-graph discovery ("Fans of {Artist} also like") ----------------
const SIMILAR_MAX_ANCHORS = 2;
const ARTIST_GRAPH_BASE_ANCHORS = 2;
const ARTIST_GRAPH_HIGH_APPETITE = 0.45; // ≥ this → one extra anchor + discovery surfaced earlier
const ARTIST_GRAPH_MAX_ANCHORS = 3;
const ARTIST_GRAPH_RELATED_CONSIDERED = 4; // top related artists eyed per anchor…
const ARTIST_GRAPH_RELATED_FETCHED = 3; // …of which we fetch this many (budget permitting)
const ARTIST_GRAPH_TRACKS_PER_RELATED = 3;
const ARTIST_GRAPH_SHELF_SIZE = 14;
const ARTIST_GRAPH_MAX_FETCHES = 8; // hard cap on artist-page fetches per home build

const COMMUNITY_PREVIEWS = 6;
const COMMUNITY_PREVIEW_TRACKS = 10;
const COMMUNITY_TRACK_SEEDS = 2;
const COMMUNITY_ARTIST_SEEDS = 3;
// Two tracks already make a repeat pattern, so On Repeat appears sooner than other shelves.
const ON_REPEAT_MIN = 2;

// Cross-reload repetition guard: a session-scoped FIFO ring of recently-surfaced track ids.
// Discovery/recall shelves avoid these so reloading the home yields fresh content; On Repeat
// and Daily Mixes deliberately ignore it (they are meant to be stable).
const RECENTLY_SHOWN_MAX = 200;

let recentlyShown: string[] = [];

function snapshotRecentlyShown(): Set<string> {
  return new Set(recentlyShown);
}

function rememberShown(ids: Iterable<string>): void {
  for (const id of ids) {
    if (!id || recentlyShown.includes(id)) continue;
    recentlyShown.push(id);
  }
  if (recentlyShown.length > RECENTLY_SHOWN_MAX) {
    recentlyShown = recentlyShown.slice(recentlyShown.length - RECENTLY_SHOWN_MAX);
  }
}

/** artist_key → a representative seed videoId, mirroring the backend's `artist_key()`
 *  (channelId when present, else lowercased channelName). First (most recent) wins. */
function historyArtistSeeds(history: WatchHistoryRecord[]): Map<string, string> {
  const seeds = new Map<string, string>();
  for (const h of history) {
    if (!h.videoId) continue;
    const id = (h.channelId ?? '').trim();
    const key = id !== '' ? id : (h.channelName ?? '').trim().toLowerCase();
    if (key && !seeds.has(key)) seeds.set(key, h.videoId);
  }
  return seeds;
}

interface SimilarAnchor {
  key: string;
  name: string;
  seed: string;
  /** The key is a browse id, so the anchor has an artist page and photo. */
  idKeyed: boolean;
}

// "Similar to {Artist}" — song-radio around the user's favorite artists. Anchors are taken
// from the brain's affinity ranking (the real taste model) and grounded to a seed track via
// history; only when the profile is cold/unavailable does it fall back to raw history counts.
async function buildSimilarTo(
  profile: MusicTasteProfile | null,
  history: WatchHistoryRecord[],
  used: Set<string>,
  usedAnchors: Set<string>,
  avoid: Set<string>,
): Promise<PersonalSection[]> {
  if (history.length === 0) return [];
  const seeds = historyArtistSeeds(history);

  const anchors: SimilarAnchor[] = [];
  for (const a of profile?.topArtists ?? []) {
    if (usedAnchors.has(a.key)) continue;
    const seed = seeds.get(a.key);
    if (!seed) continue;
    anchors.push({ key: a.key, name: a.name, seed, idKeyed: a.idKeyed });
    if (anchors.length >= SIMILAR_MAX_ANCHORS) break;
  }
  if (anchors.length === 0) {
    // Fallback: top artists by raw history counts (cold brain or profile fetch failed).
    const byArtist = new Map<string, WatchHistoryRecord[]>();
    for (const h of history) {
      const artist = (h.channelName ?? '').trim();
      if (!artist) continue;
      const list = byArtist.get(artist) ?? [];
      list.push(h);
      byArtist.set(artist, list);
    }
    const top = shuffled(
      [...byArtist.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6),
    ).slice(0, SIMILAR_MAX_ANCHORS);
    for (const [artist, recs] of top) {
      const seed = recs.find((r) => r.videoId)?.videoId;
      if (!seed) continue;
      const key = (recs[0]?.channelId ?? '').trim() || artist.toLowerCase();
      if (usedAnchors.has(key)) continue;
      anchors.push({ key, name: artist, seed, idKeyed: false });
    }
  }

  const sections: PersonalSection[] = [];
  const seenSeeds = new Set<string>();
  for (const anchor of anchors) {
    usedAnchors.add(anchor.key);
    const [page, artist] = await Promise.all([
      getMusicRelatedTyped(anchor.seed).catch(() => null),
      anchor.idKeyed ? recallArtist(anchor.key) : Promise.resolve(null),
    ]);
    if (!page) continue;
    const artistRoute = anchor.idKeyed ? `/music/artist/${anchor.key}` : undefined;
    const songs = takeUnused(await ranked(audioMusicOnly(page.songs), 'similar'), 10, used, avoid);
    const row = interleaveSimilar(songs.map(toYTSong), [
      page.artists.slice(0, 2).map((item) => ({ type: 'artist' as const, ...item })),
      page.playlists.slice(0, 2).map((item) => ({ type: 'playlist' as const, ...item })),
    ]);
    if (row.length >= MIN_SHELF_ITEMS) {
      seenSeeds.add(anchor.seed);
      sections.push({
        id: `similar-${anchor.key}`,
        title: anchor.name,
        subtitle: getString('music_similar_to'),
        seedArt: artist?.header.thumbnail ? { url: artist.header.thumbnail, round: true } : undefined,
        route: artistRoute,
        items: row,
      });
    }
    // Alternate recordings of the seed song itself, so the header names that song.
    const performances = page.otherPerformances.slice(0, 12).map(toYTSong);
    if (performances.length >= 3) sections.push({
      id: `performances-${anchor.key}`,
      title: history.find((record) => record.videoId === anchor.seed)?.title ?? anchor.name,
      subtitle: getString('music_other_performances'),
      playAll: true,
      items: performances,
    });
    const albums = page.albums.slice(0, 12).map((item) => ({ type: 'album' as const, ...item }));
    // The related page titles this shelf with the artist's name and links it to the artist.
    const moreFrom = page.sections.find((section) => section.shelfType === 'moreFromArtist');
    const moreFromId = moreFrom?.artistBrowseId;
    if (albums.length >= 3) sections.push({
      id: `artist-albums-${anchor.key}`,
      title: moreFrom?.title || anchor.name,
      subtitle: getString('music_more_from'),
      route: moreFromId ? `/music/artist/${moreFromId}` : artistRoute,
      items: albums,
    });
  }

  const recent = history[0];
  if (recent?.videoId && !seenSeeds.has(recent.videoId)) {
    const page = await getMusicRelatedTyped(recent.videoId).catch(() => null);
    const items = takeUnused(await ranked(audioMusicOnly(page?.songs ?? []), 'similar'), 12, used, avoid);
    if (items.length >= MIN_SHELF_ITEMS) {
      sections.push({
        id: `similar-${recent.videoId}`,
        title: recent.title,
        subtitle: getString('music_similar_to'),
        items: items.map(toYTSong),
      });
    }
  }
  return sections;
}

// "Fans of {Artist} also like" — the artist-similarity graph. For the user's top id-keyed
// artists, follow the artist page's "Fans might also like" edge into adjacent artists and
// surface their top tracks. This widens discovery beyond same-song radio. Bounded to
// ARTIST_GRAPH_MAX_FETCHES artist-page calls per build; skipped on cold-start (no anchors).
async function buildArtistGraph(
  profile: MusicTasteProfile | null,
  used: Set<string>,
  usedAnchors: Set<string>,
  avoid: Set<string>,
): Promise<PersonalSection[]> {
  if (!profile || profile.maturity === 'cold_start') return [];
  const candidates = profile.topArtists.filter((a) => a.idKeyed && !usedAnchors.has(a.key));
  if (candidates.length === 0) return [];

  const anchorCount =
    profile.discoveryAppetite >= ARTIST_GRAPH_HIGH_APPETITE
      ? ARTIST_GRAPH_MAX_ANCHORS
      : ARTIST_GRAPH_BASE_ANCHORS;
  const anchors = candidates.slice(0, anchorCount);

  const sections: PersonalSection[] = [];
  const seenRelated = new Set<string>(); // dedupe related artists across anchors
  let fetches = 0;

  for (const anchor of anchors) {
    if (fetches >= ARTIST_GRAPH_MAX_FETCHES) break;
    usedAnchors.add(anchor.key);

    fetches += 1;
    const related = (await recallArtist(anchor.key))?.related;
    if (!related) continue;

    const budget = Math.max(0, ARTIST_GRAPH_MAX_FETCHES - fetches);
    const fetchable = related
      .filter((r) => r.id && !seenRelated.has(r.id))
      .slice(0, ARTIST_GRAPH_RELATED_CONSIDERED)
      .slice(0, Math.min(ARTIST_GRAPH_RELATED_FETCHED, budget));
    if (fetchable.length === 0) continue;
    fetchable.forEach((r) => seenRelated.add(r.id));
    fetches += fetchable.length;

    const pages = await Promise.all(fetchable.map((r) => recallArtist(r.id)));
    const pool = pages.flatMap((page) =>
      audioMusicOnly(page?.topSongs ?? []).slice(0, ARTIST_GRAPH_TRACKS_PER_RELATED));

    const rankedPool = await ranked(audioMusicOnly(pool), 'similar');
    const items = takeUnused(rankedPool, ARTIST_GRAPH_SHELF_SIZE, used, avoid).map(toYTSong);
    if (items.length >= MIN_SHELF_ITEMS) {
      sections.push({
        id: `fans-${anchor.key}`,
        title: getString('music_fans_also_like', anchor.name),
        items,
      });
    }
  }
  return sections;
}

async function buildDailyDiscover(
  history: WatchHistoryRecord[],
  used: Set<string>,
  avoid: Set<string>,
): Promise<PersonalSection | null> {
  if (history.length === 0) return null;
  const seeds = shuffled(history).slice(0, 8);
  const results = await Promise.all(seeds.map((seed) => relatedSongs(seed.videoId)));
  const pool = await ranked(audioMusicOnly(results.flat()), 'discover');
  const items = takeUnused(pool, 12, used, avoid).map(toYTSong);
  if (items.length < MIN_SHELF_ITEMS) return null;
  return { id: 'daily-discover', title: getString('music_daily_discover'), items };
}

const isCommunityPlaylist = (playlist: PlaylistItem): boolean => {
  const author = (playlist.author?.name ?? '').trim().toLowerCase();
  return !playlist.id.startsWith('RD') && !playlist.id.startsWith('OLAK')
    && author !== '' && author !== 'youtube' && author !== 'youtube music';
};

/** The most recent listen of each of the first `count` distinct artists. */
function distinctArtistSeeds(history: WatchHistoryRecord[], count: number): WatchHistoryRecord[] {
  const seen = new Set<string>();
  return history.filter((record) => {
    const key = (record.channelId ?? '').trim() || (record.channelName ?? '').trim().toLowerCase();
    if (!record.videoId || !key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, count);
}

// Community playlists, as on Android: the related playlists of recent listens plus the
// "Featured on" playlists of the top artists (not the artists' own), a session pick of
// up to six, each hydrated for its preview. A text search only stands in when there is
// no listening to seed from.
async function buildFromCommunity(
  history: WatchHistoryRecord[],
  profile: MusicTasteProfile | null,
): Promise<PersonalSection | null> {
  const trackSeeds = distinctArtistSeeds(history, COMMUNITY_TRACK_SEEDS);
  const anchors = (profile?.topArtists ?? []).filter((artist) => artist.idKeyed).slice(0, COMMUNITY_ARTIST_SEEDS);
  const [related, artistPages] = await Promise.all([
    Promise.all(trackSeeds.map((seed) => getMusicRelatedTyped(seed.videoId).catch(() => null))),
    Promise.all(anchors.map((artist) => recallArtist(artist.key))),
  ]);
  const featured = artistPages.flatMap((page) => (page?.featuredOn ?? [])
    .filter((playlist) => (playlist.author?.name ?? '').trim().toLowerCase()
      !== page?.header.title.trim().toLowerCase()));
  let candidates = [...related.flatMap((page) => page?.playlists ?? []), ...featured].filter(isCommunityPlaylist);
  if (candidates.length === 0 && history.length === 0) {
    candidates = await searchMusicTyped('community playlist', 'community_playlists')
      .then((res) => res.sections.flatMap((section) => section.items)
        .filter((it): it is Extract<YTItem, { type: 'playlist' }> => it.type === 'playlist')
        .filter(isCommunityPlaylist))
      .catch(() => []);
  }
  const unique = [...new Map(candidates.map((playlist) => [playlist.id, playlist])).values()];
  const picked = pickForSession(unique, COMMUNITY_PREVIEWS, (playlist) => playlist.id, 'community');
  if (picked.length === 0) return null;

  const pages = await Promise.all(picked
    .map((playlist) => getMusicPlaylistPage(playlist.id, { preferCached: true }).catch(() => null)));
  const previews: Record<string, SongItem[]> = {};
  const playable = picked.filter((playlist, index) => {
    const tracks = audioMusicOnly(pages[index]?.songs ?? []).slice(0, COMMUNITY_PREVIEW_TRACKS);
    if (tracks.length === 0) return false;
    previews[playlist.id] = tracks;
    return true;
  });
  if (playable.length === 0) return null;
  return {
    id: 'from-community',
    title: getString('music_from_community'),
    items: playable.map((playlist) => ({ type: 'playlist' as const, ...playlist })),
    previews,
  };
}

// "On Repeat": the user's heavy-rotation tracks (ACT-R activation), resolved locally
// by the music brain — no network. Empty until there's enough listening history.
async function buildHeavyRotation(used: Set<string>): Promise<PersonalSection | null> {
  try {
    const songs = audioMusicOnly(await getHeavyRotation(16));
    const items = takeUnused(songs, 16, used).map(toYTSong);
    if (items.length < ON_REPEAT_MIN) return null;
    return { id: 'on-repeat', title: getString('music_on_repeat'), items };
  } catch {
    return null;
  }
}

// Daily Mixes: clusters of the user's favorite artists (grouped by co-listening in the
// music brain), each expanded into a playlist via YT Music related songs and ranked.
async function buildDailyMixes(used: Set<string>): Promise<PersonalSection[]> {
  let mixes;
  try {
    mixes = await getDailyMixes(3);
  } catch {
    return [];
  }
  const sections: PersonalSection[] = [];
  for (const mix of mixes) {
    const pool = await expandDailyMix(mix);
    if (sections.length === 0 && pool.length > 0) {
      writeCachedDailyMix(mix.label || getString('music_daily_mix'), pool);
    }
    const items = takeUnused(pool, 14, used).map(toYTSong);
    if (items.length >= MIN_SHELF_ITEMS) {
      const cover = items[0]?.type === 'song' ? items[0].thumbnail : '';
      sections.push({
        id: dailyMixId(mix),
        title: `${mix.label} ${getString('music_mix')}`,
        subtitle: getString('music_daily_mix'),
        seedArt: cover ? { url: cover } : undefined,
        items,
        route: dailyMixRoute(mix),
      });
    }
  }
  return sections;
}

// Trending: the song chart, or YouTube Music's home songs when there is none, discovery-ranked —
// replaces the old hardcoded artist list.
async function buildTrending(
  used: Set<string>,
  avoid: Set<string>,
): Promise<PersonalSection | null> {
  const pool = await ranked(await trendingSongs(), 'discover');
  const items = takeUnused(pool, 16, used, avoid).map(toYTSong);
  if (items.length < MIN_SHELF_ITEMS) return null;
  return { id: 'popular-songs', title: getString('music_trending'), items };
}

interface BuiltSections {
  heavy: PersonalSection | null;
  mixes: PersonalSection[];
  fans: PersonalSection[];
  similar: PersonalSection[];
  daily: PersonalSection | null;
  community: PersonalSection | null;
  popular: PersonalSection | null;
}

// Dynamically orders the home shelves from the user's state instead of a fixed list:
//  • cold_start → comfort/charts-led (no artist-graph yet); never an empty home.
//  • high discovery appetite → graph-driven discovery surfaced early (after On Repeat).
//  • otherwise → comfort-first, discovery after.
function planSections(profile: MusicTasteProfile | null, b: BuiltSections): PersonalSection[] {
  const maturity = profile?.maturity ?? 'cold_start';
  const highAppetite = (profile?.discoveryAppetite ?? 0) >= ARTIST_GRAPH_HIGH_APPETITE;
  const out: PersonalSection[] = [];
  const push = (s: PersonalSection | null | undefined) => {
    if (s) out.push(s);
  };
  const pushAll = (arr: PersonalSection[]) => out.push(...arr);

  if (maturity === 'cold_start') {
    push(b.heavy);
    push(b.popular);
    push(b.daily);
    push(b.community);
    pushAll(b.similar);
  } else if (highAppetite) {
    push(b.heavy);
    pushAll(b.fans);
    push(b.daily);
    pushAll(b.mixes);
    pushAll(b.similar);
    push(b.community);
    push(b.popular);
  } else {
    push(b.heavy);
    pushAll(b.mixes);
    pushAll(b.similar);
    pushAll(b.fans);
    push(b.daily);
    push(b.community);
    push(b.popular);
  }
  return out;
}

const EMPTY_BUILD: BuiltSections = {
  heavy: null, mixes: [], fans: [], similar: [], daily: null, community: null, popular: null,
};

function sectionItemIds(sections: PersonalSection[]): Set<string> {
  const ids = new Set<string>();
  for (const section of sections) for (const item of section.items) {
    const id = ytItemId(item);
    if (id) ids.add(id);
  }
  return ids;
}

export function useMusicPersonalization(): MusicPersonalization {
  const [quickPicks, setQuickPicks] = useState<SongItem[]>([]);
  const [sections, setSections] = useState<PersonalSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [maturity, setMaturity] = useState<MusicTasteProfile['maturity']>('cold_start');
  const [dataVersion, setDataVersion] = useState(0);
  const [dayKey, setDayKey] = useState(() => localDayKey());

  const historyRef = useRef<WatchHistoryRecord[]>([]);
  const profileRef = useRef<MusicTasteProfile | null>(null);
  const sectionIdsRef = useRef<Set<string>>(new Set());
  const sectionsReqRef = useRef(0);
  const quickReqRef = useRef(0);

  // Refresh Daily Mixes automatically if the app stays open across midnight.
  useEffect(() => {
    const syncDay = () => {
      const today = localDayKey();
      setDayKey((prev) => (prev === today ? prev : today));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncDay();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncDay);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncDay);
    };
  }, []);

  useEffect(() => {
    const req = ++sectionsReqRef.current;
    setLoading(true);
    (async () => {
      const [history, profile] = await Promise.all([
        getMusicHistory(HISTORY_SEED_LIMIT, 0).catch(() => [] as WatchHistoryRecord[]),
        getMusicTasteProfile().catch(() => null),
      ]);
      if (sectionsReqRef.current !== req) return;
      historyRef.current = history;
      profileRef.current = profile;
      setMaturity(profile?.maturity ?? 'cold_start');

      const communityP = buildFromCommunity(history, profile);
      const used = new Set<string>();
      const usedAnchors = new Set<string>();
      // Avoid re-surfacing tracks shown on a recent reload — discovery/recall shelves only.
      const avoid = snapshotRecentlyShown();
      const built: BuiltSections = { ...EMPTY_BUILD };
      // Each stage publishes as soon as it lands, in planned order, so fast local
      // shelves never wait behind slower network-backed ones.
      const publish = (): boolean => {
        if (sectionsReqRef.current !== req) return false;
        const next = planSections(profile, built);
        sectionIdsRef.current = sectionItemIds(next);
        setSections(next);
        return true;
      };

      // On Repeat + Daily Mixes run first (claim the strongest tracks) and intentionally
      // ignore the recently-shown ring — they are meant to be stable. The artist-graph then
      // claims the best id-keyed anchors before Similar-To takes the remainder.
      built.heavy = await buildHeavyRotation(used);
      if (!publish()) return;
      setLoading(false);
      setDataVersion((version) => version + 1);
      built.mixes = await buildDailyMixes(used);
      if (!publish()) return;
      built.fans = await buildArtistGraph(profile, used, usedAnchors, avoid);
      if (!publish()) return;
      built.similar = await buildSimilarTo(profile, history, used, usedAnchors, avoid);
      if (!publish()) return;
      built.daily = await buildDailyDiscover(history, used, avoid);
      built.popular = await buildTrending(used, avoid);
      built.community = await communityP;
      if (!publish()) return;
      rememberShown(sectionIdsRef.current); // refresh the cross-reload repetition guard
    })().catch(() => {
      if (sectionsReqRef.current === req) setLoading(false);
    });
    return () => {
      sectionsReqRef.current += 1;
    };
  }, [dayKey]);

  // Quick picks are built when Home opens, seeded by whatever is playing then.
  // Rebuilding on every track change fired a dozen YouTube Music requests at the
  // exact moment the new track needed the connection to start.
  useEffect(() => {
    if (dataVersion === 0) return;
    const req = ++quickReqRef.current;
    const currentTrack = useMusicPlayerStore.getState().currentTrack;
    void buildQuickPicks(historyRef.current, currentTrack, new Set(sectionIdsRef.current), profileRef.current)
      .then((picks) => {
        if (quickReqRef.current === req) setQuickPicks(picks);
      })
      .catch(() => undefined);
    return () => {
      quickReqRef.current += 1;
    };
  }, [dataVersion]);

  return { quickPicks, sections, loading, maturity };
}

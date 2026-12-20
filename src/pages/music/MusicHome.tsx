import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';

import { CategoryChips } from '../../components/layout/CategoryChips';
import { PinnedBar } from '../../components/layout/PinnedBar';
import { MusicItemCard } from '../../components/music/MusicItemCard';
import { CommunityPlaylistCard } from '../../components/music/CommunityPlaylistCard';
import { MusicMoodShelf } from '../../components/music/MusicMoodShelf';
import { MusicQuickPicksShelf } from '../../components/music/MusicQuickPicksShelf';
import { MusicSpeedDial } from '../../components/music/MusicSpeedDial';
import { MusicShelf } from '../../components/music/MusicShelf';
import { Button } from '../../components/ui/Button';
import { useMusicChipFilter, useMusicHome } from '../../lib/useMusicHome';
import { useMusicPersonalization } from '../../lib/useMusicPersonalization';
import { useMusicDiscoverySections } from '../../lib/useMusicDiscoverySections';
import { useMusicMoreSections } from '../../lib/useMusicMoreSections';
import { useMusicLibraryShelves } from '../../lib/useMusicLibraryShelves';
import { useLastFmDiscovery } from '../../lib/useLastFmDiscovery';
import { isShelfShown, parseHiddenShelves } from '../../lib/musicHomeShelves';
import { useMusicCharts } from '../../lib/useMusicCharts';
import { useMusicMoods } from '../../lib/useMusicMoods';
import { composeMusicFeed, type MusicFeedSection } from '../../lib/musicFeedComposer';
import { musicSeeAllRoute } from '../../lib/musicRoutes';
import { shuffled } from '../../lib/musicRecall';
import { usePreference } from '../../lib/usePreference';
import { SETTINGS } from '../../lib/settings/schema';
import { useMusicPlayerStore } from '../../store/useMusicPlayerStore';
import { useMusicArtistHidden, useMusicHiddenFilter } from '../../store/useMusicActionsStore';
import { useAiListMatcher } from '../../lib/aiList/useAiList';
import { aiHidesRecommended } from '../../lib/aiList/music';
import { MIN_SHELF_ITEMS } from '../../lib/musicRecall';
import { getString } from '../../lib/i18n/index';
import { episodeAsSong } from '../../lib/searchResults';
import { useGridStyle } from '../../lib/useGridColumns';
import { useScrollPageToTop } from '../../lib/useScrollContainer';
import type { AlbumItem, ArtistItem, MoodAndGenreItem, MusicHomeChip, PlaylistItem, PodcastItem, SongItem, YTItem } from '../../types/music';
import { usePageRefresh } from '../../lib/pageRefresh';
import { useBackOnline } from '../../lib/useBackOnline';

const songsOf = (items: YTItem[]): SongItem[] =>
  items.flatMap((i) => (i.type === 'song' ? [i] : i.type === 'episode' ? [episodeAsSong(i)] : []));

const NO_CHIPS: MusicHomeChip[] = [];

// Three full rows of tiles on the widest layout.
const MOOD_TILES = 18;

function SquareSkeleton({ fill }: { fill?: boolean }) {
  return (
    <div className={`flex shrink-0 animate-pulse flex-col gap-3 ${fill ? 'w-full' : 'w-40 md:w-48 lg:w-56'}`}>
      <div className="aspect-square w-full rounded-xl bg-surface-container-low" />
      <div className="h-3.5 w-3/4 rounded bg-surface-container-low" />
      <div className="h-3 w-1/2 rounded bg-surface-container-low" />
    </div>
  );
}

export default function MusicHome() {
  const gridStyle = useGridStyle({ density: 'dense' });
  const navigate = useNavigate();
  const playQueue = useMusicPlayerStore((s) => s.playQueue);
  const { data, loading, error, reload, loadMore, hasMore, loadingMore, loadMoreError } = useMusicHome();
  usePageRefresh(() => void reload());
  // Only with nothing on screen: shelves the viewer is reading never swap by themselves.
  useBackOnline(() => void reload(), Boolean(error) && !data);
  useBackOnline(loadMore, Boolean(loadMoreError));
  const personalization = useMusicPersonalization();
  const discoverySections = useMusicDiscoverySections();
  const [chartCountry] = usePreference(SETTINGS.TRENDING_REGION, 'US');
  const charts = useMusicCharts(chartCountry);
  const moods = useMusicMoods();
  const moreSections = useMusicMoreSections(data?.chips ?? NO_CHIPS, moods.groups);
  const libraryShelves = useMusicLibraryShelves();
  const [hiddenShelvesRaw] = usePreference(SETTINGS.MUSIC_HOME_HIDDEN_SHELVES);
  const hiddenShelves = useMemo(() => parseHiddenShelves(hiddenShelvesRaw), [hiddenShelvesRaw]);
  const lastFm = useLastFmDiscovery(!hiddenShelves.has('LASTFM_DISCOVER'));
  const requestLastFm = lastFm.request;
  const isHidden = useMusicHiddenFilter();
  const isArtistHidden = useMusicArtistHidden();
  // Drop blocked/dismissed songs and blocked-artist cards from every shelf.
  const visible = (items: YTItem[]): YTItem[] =>
    items.filter((it) =>
      it.type === 'song' ? !isHidden(it) : it.type === 'artist' ? !isArtistHidden(it) : true,
    );
  // Recommendations also drop AI music; your library shelves keep everything, as on Android.
  const ai = useAiListMatcher();
  const recommendedSections = <S extends { items: YTItem[]; route?: string | null }>(sections: S[]): S[] =>
    sections.flatMap((section) => {
      const items = visible(section.items);
      if (!ai.isMusicActive) return [{ ...section, items }];
      const kept = items.filter((item) => !aiHidesRecommended(ai, item));
      // A Daily Mix the filter thins out below a shelf's minimum goes, rather than showing two songs.
      const thinMix = section.route?.startsWith('/music/mix/') && kept.length < items.length && kept.length < MIN_SHELF_ITEMS;
      return thinMix ? [] : [{ ...section, items: kept }];
    });

  const chips = (data?.chips ?? []).filter((chip) => !!chip.browseId);
  const categories = [getString('music_mood_all'), ...chips.map((chip) => chip.title).filter(Boolean)];
  const [activeMood, setActiveMood] = useState<string>(getString('music_mood_all'));
  const activeChip = useMemo(
    () => chips.find((c) => c.title === activeMood) ?? null,
    [chips, activeMood],
  );
  useEffect(() => {
    if (activeMood !== getString('music_mood_all') && !chips.some((chip) => chip.title === activeMood)) {
      setActiveMood(getString('music_mood_all'));
    }
  }, [activeMood, chips]);
  // The category bar stays pinned (#1074), so another category would otherwise open wherever this
  // one was scrolled to.
  const scrollPageToTop = useScrollPageToTop();
  const pickMood = (mood: string) => {
    if (mood !== activeMood) scrollPageToTop();
    setActiveMood(mood);
  };
  const chipFilter = useMusicChipFilter(activeChip);
  useBackOnline(chipFilter.reload, Boolean(chipFilter.error));

  const isFiltering = !!activeChip;
  const pageHasMore = isFiltering ? chipFilter.hasMore : hasMore;
  const pageLoadingMore = isFiltering ? chipFilter.loadingMore : loadingMore;
  const pageLoadMore = isFiltering ? chipFilter.loadMore : loadMore;

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!pageHasMore || pageLoadingMore || typeof IntersectionObserver === 'undefined') return;
    const target = sentinelRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void pageLoadMore();
      },
      { rootMargin: '0px 0px 800px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [pageHasMore, pageLoadingMore, pageLoadMore]);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!lastFm.available || typeof IntersectionObserver === 'undefined') return;
    const target = feedEndRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) requestLastFm();
      },
      { rootMargin: '0px 0px 800px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [lastFm.available, requestLastFm]);

  const playTrack = (track: SongItem, context: SongItem[], source: string | null) => {
    const queue = context.length ? context : [track];
    const id = track.videoId ?? track.id;
    const startIndex = Math.max(0, queue.findIndex((t) => (t.videoId ?? t.id) === id));
    void playQueue(queue, startIndex, source);
  };

  const openAlbum = (a: AlbumItem) => navigate(`/music/album/${a.browseId}`);
  const openArtist = (a: ArtistItem) => navigate(`/music/artist/${a.id}`);
  const openPlaylist = (p: PlaylistItem) => navigate(`/music/playlist/${p.id}`);
  const openPodcast = (p: PodcastItem) => navigate(`/music/playlist/${p.id}`);
  const moodItems = moods.groups.flatMap((group) => group.items).slice(0, MOOD_TILES);
  const openMood = (mood: MoodAndGenreItem) =>
    navigate(musicSeeAllRoute(mood.browseId, mood.params, mood.title));

  const renderCard = (item: YTItem, songContext: SongItem[], source: string | null, fill = false) => {
    switch (item.type) {
      case 'song':
        return item.musicVideoType && item.musicVideoType !== 'MUSIC_VIDEO_TYPE_ATV'
          ? <MusicItemCard variant="video" item={item} fill={fill}
              onPlay={() => navigate(`/watch/${item.videoId ?? item.id}`)}
              onOpen={() => navigate(`/watch/${item.videoId ?? item.id}`)} />
          : <MusicItemCard variant="song" item={item} fill={fill} onPlay={() => playTrack(item, songContext, source)} />;
      case 'album':
        return (
          <MusicItemCard variant="album" item={item} fill={fill} onPlay={() => openAlbum(item)} onOpen={() => openAlbum(item)} />
        );
      case 'playlist':
        return (
          <MusicItemCard
            variant="playlist"
            item={item}
            fill={fill}
            onPlay={() => openPlaylist(item)}
            onOpen={() => openPlaylist(item)}
          />
        );
      case 'artist':
        return <MusicItemCard variant="artist" item={item} fill={fill} onOpen={() => openArtist(item)} />;
      case 'podcast':
        return (
          <MusicItemCard
            variant="podcast"
            item={item}
            fill={fill}
            onPlay={() => openPodcast(item)}
            onOpen={() => openPodcast(item)}
          />
        );
      case 'episode': {
        const asSong = episodeAsSong(item);
        return (
          <MusicItemCard
            variant="episode"
            item={item}
            fill={fill}
            onPlay={() => playTrack(asSong, songContext, source)}
            onOpen={() => playTrack(asSong, songContext, source)}
          />
        );
      }
      default:
        return null;
    }
  };

  const renderBody = () => {
    const hasLocal = personalization.quickPicks.length > 0 || personalization.sections.length > 0
      || discoverySections.length > 0;
    if (error && !data && !hasLocal) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
          <AlertTriangle className="h-8 w-8 text-chrome-neutral-500" />
          <p className="text-sm text-chrome-neutral-400">{getString('music_error_generic')}</p>
          <Button variant="secondary" onClick={() => void reload()}>
            {getString('music_retry')}
          </Button>
        </div>
      );
    }

    if (activeChip) {
      const items = visible(chipFilter.items).filter((item) => !aiHidesRecommended(ai, item));
      const songContext = songsOf(items);
      if (chipFilter.error && items.length === 0) {
        return <div className="flex flex-col items-center gap-3 py-20 text-center">
          <p className="text-sm text-chrome-neutral-400">{getString('music_error_generic')}</p>
          <Button variant="secondary" onClick={chipFilter.reload}>{getString('music_retry')}</Button>
        </div>;
      }
      if (!chipFilter.loading && items.length === 0) {
        return <p className="py-20 text-center text-sm text-chrome-neutral-400">{getString('music_chip_empty')}</p>;
      }
      return (
        <div className="flow-grid gap-y-6" style={gridStyle}>
          {chipFilter.loading && items.length === 0
            ? Array.from({ length: 18 }).map((_, i) => <SquareSkeleton key={i} fill />)
            : items.map((item, i) => <div key={i}>{renderCard(item, songContext, activeChip.title, true)}</div>)}
        </div>
      );
    }

    if (loading && !data && !hasLocal) {
      return (
        <div className="flex flex-col gap-10">
          {Array.from({ length: 5 }).map((_, i) => (
            <MusicShelf key={i} title="" items={[]} loading skeletonShape="square" renderItem={() => null} />
          ))}
        </div>
      );
    }

    const quickPicks = personalization.quickPicks.filter(
      (track) => !isHidden(track) && !aiHidesRecommended(ai, { ...track, type: 'song' }),
    );
    const feed = composeMusicFeed(
      [
        ...libraryShelves.map((section) => ({ ...section, items: visible(section.items) })),
        ...recommendedSections([...personalization.sections, ...discoverySections, ...moreSections, ...lastFm.sections]),
      ],
      recommendedSections([...(data?.sections ?? []), ...charts]),
      personalization.maturity, quickPicks, { hasMoods: moodItems.length > 0 },
    ).filter((entry) => isShelfShown(entry, hiddenShelves));

    const headerActions = (section: MusicFeedSection, items: YTItem[]) => {
      if (section.route) return { onNavigate: () => navigate(section.route as string) };
      if (section.playAll) {
        const songs = songsOf(items);
        return { onPlayAll: () => void playQueue(songs, 0, section.title) };
      }
      if (section.browseId) {
        const route = musicSeeAllRoute(section.browseId, section.params, section.title, items);
        return { onSeeAll: () => navigate(route) };
      }
      return {};
    };

    const renderShelf = (section: MusicFeedSection) => {
      const items = visible(section.items).slice(0, 20);
      if (items.length === 0) return null;
      const songContext = songsOf(items);
      if (section.id === 'speed-dial') {
        return (
          <MusicSpeedDial
            title={section.title}
            tracks={songContext}
            onPlay={(track) => playTrack(track, songContext, section.title)}
            onShuffle={() => void playQueue(shuffled(songContext), 0, section.title)}
          />
        );
      }
      return (
        <MusicShelf
          title={section.title}
          subtitle={section.subtitle}
          seedArt={section.seedArt}
          items={items}
          {...headerActions(section, items)}
          skeletonShape={items[0]?.type === 'artist' ? 'circle' : 'square'}
          renderItem={(item) => {
            const preview = item.type === 'playlist'
              ? (section.previews?.[item.id] ?? []).filter((track) => !isHidden(track)) : [];
            return item.type === 'playlist' && preview.length > 0
              ? <CommunityPlaylistCard playlist={item} preview={preview}
                  onOpen={() => openPlaylist(item)}
                  onPlay={() => void playQueue(preview, 0, item.title)}
                  onPlayPreview={(track) => playTrack(track, preview, item.title)} />
              : renderCard(item, songContext, section.title);
          }}
        />
      );
    };

    if (!feed.length && !loading) {
      return <p className="py-20 text-center text-sm text-chrome-neutral-400">{getString('music_empty')}</p>;
    }
    const quickTitle = getString('music_quick_picks');
    return (
      <div className="flex flex-col gap-10">
        {feed.map((entry) => {
          if (entry.kind === 'quickPicks') {
            return (
              <MusicQuickPicksShelf
                key="quick-picks"
                title={quickTitle}
                tracks={quickPicks}
                onPlay={(track) => playTrack(track, quickPicks, quickTitle)}
              />
            );
          }
          if (entry.kind === 'moods') {
            return (
              <MusicMoodShelf
                key="moods"
                title={getString('music_moods_and_genres')}
                moods={moodItems}
                onOpen={openMood}
                onBrowse={() => navigate('/music/moods')}
              />
            );
          }
          return <div key={entry.section.id}>{renderShelf(entry.section)}</div>;
        })}
      </div>
    );
  };

  return (
    <div className="px-6 py-6 lg:px-8">
      <PinnedBar className="-mx-6 mt-1 mb-8 px-6 lg:-mx-8 lg:px-8">
        <CategoryChips
          categories={categories}
          activeCategory={activeMood}
          onCategoryChange={pickMood}
          sticky={false}
        />
      </PinnedBar>
      {renderBody()}
      <div ref={feedEndRef} className="h-px w-full" />

      {error && (data || personalization.quickPicks.length || personalization.sections.length
        || discoverySections.length) && (
        <div className="mt-5 flex items-center gap-3 text-sm text-chrome-neutral-400">
          <span>{getString('music_error_generic')}</span>
          <Button variant="secondary" onClick={() => void reload()}>{getString('music_retry')}</Button>
        </div>
      )}
      {loadMoreError && <p className="text-center text-sm text-chrome-neutral-400">{loadMoreError}</p>}

      {!error && pageHasMore && (
        <div className="flex flex-col items-center gap-3 py-10">
          <div ref={sentinelRef} className="h-px w-full" />
          <button
            type="button"
            onClick={() => void pageLoadMore()}
            disabled={pageLoadingMore}
            className="inline-flex items-center gap-2 rounded-full bg-surface-container-high px-5 py-2.5 text-sm font-medium text-chrome-neutral-200 transition-colors duration-200 ease-out hover:bg-surface-container-highest disabled:opacity-50"
          >
            {pageLoadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
            {getString('music_load_more')}
          </button>
        </div>
      )}
    </div>
  );
}

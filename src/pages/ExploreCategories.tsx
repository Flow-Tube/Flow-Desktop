import { useMemo } from 'react';
import { ArrowLeft, Loader2, RefreshCcw, RotateCcw } from 'lucide-react';
import { CategoryChips } from '../components/layout/CategoryChips';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { IconButton } from '../components/ui/IconButton';
import { Select } from '../components/ui/Select';
import { VideoGrid } from '../components/video/VideoGrid';
import { ExploreShelfSection } from '../components/explore/ExploreShelfSection';
import { ChannelPlaylistsGrid } from '../components/channel/ChannelGrids';
import { getString } from '../lib/i18n/index';
import { EXPLORE_DESTINATIONS, exploreDestinationFrom, shelvesWithShorts, useExplore } from '../lib/useExplore';
import { useSearchParams } from 'react-router-dom';
import { useShortsEnabled, videosWithShorts } from '../lib/useShortsContent';
import { useInfiniteScroll } from '../lib/useInfiniteScroll';
import { REGION_OPTIONS } from '../lib/regionOptions';
import { usePageRefresh } from '../lib/pageRefresh';
import type { VideoSummary } from '../types/video';
import { useBackOnline } from '../lib/useBackOnline';

type ExploreCategoriesProps = {
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
};

export default function ExploreCategories({ onPlay, onAddToQueue }: ExploreCategoriesProps) {
  const [searchParams] = useSearchParams();
  const explore = useExplore(exploreDestinationFrom(searchParams.get('d')));
  usePageRefresh(explore.refresh);
  const { page, loading, error, seeAll, region } = explore;
  useBackOnline(explore.refresh, Boolean(error));
  const shortsEnabled = useShortsEnabled();
  const shelves = useMemo(() => shelvesWithShorts(page?.shelves ?? [], shortsEnabled), [page, shortsEnabled]);
  const seeAllVideos = useMemo(() => videosWithShorts(seeAll?.videos ?? [], shortsEnabled), [seeAll?.videos, shortsEnabled]);

  const sentinelRef = useInfiniteScroll({
    hasNextPage: Boolean(seeAll?.continuation),
    isLoading: Boolean(seeAll?.loading),
    onLoadMore: explore.loadMoreSeeAll,
  });

  const currentRegionLabel = useMemo(
    () => REGION_OPTIONS.find((option) => option.value === region)?.label ?? region,
    [region],
  );
  const destinations = EXPLORE_DESTINATIONS.map((destination) => ({ ...destination, label: getString(destination.labelKey) }));
  const activeLabel = destinations.find((destination) => destination.id === explore.destination)?.label ?? '';

  return (
    <div className="px-4 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-[1800px] flex-col gap-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
              {getString('explore_overline')}
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-chrome-neutral-100">
              {page?.title || activeLabel || getString('explore_title')}
            </h1>
            <p className="mt-1 text-sm text-chrome-neutral-400">
              {getString('explore_subtitle', currentRegionLabel)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {explore.showRegionPicker && (
              <Select value={region} onChange={explore.setRegion} options={REGION_OPTIONS} className="w-48" />
            )}
            <IconButton
              aria-label={getString('refresh')}
              title={getString('refresh')}
              onClick={explore.refresh}
              disabled={loading}
              variant="secondary"
              size="sm"
            >
              {loading ? <Loader2 className="animate-spin" /> : <RefreshCcw />}
            </IconButton>
          </div>
        </div>

        {/* Its own block, outside the title's, so it pins for the whole page (#962). */}
        <div className="sticky top-0 z-20 -mx-4 -mt-2 flex flex-col gap-4 border-b border-outline-soft bg-background px-4 pb-4 pt-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <CategoryChips
            sticky={false}
            categories={destinations.map((destination) => destination.label)}
            activeCategory={activeLabel}
            className="px-0 py-0"
            onCategoryChange={(label) => {
              const next = destinations.find((destination) => destination.label === label);
              if (next) explore.selectDestination(next.id);
            }}
          />

          {page && page.tabs.length > 1 && !seeAll && (
            <div className="flex flex-wrap gap-2">
              {page.tabs.map((tab) => (
                <Chip key={tab.title} active={tab.title === explore.activeTabTitle} onClick={() => explore.selectTab(tab)}>
                  {tab.title}
                </Chip>
              ))}
            </div>
          )}
        </div>

        {seeAll ? (
          <section className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <IconButton
                aria-label={getString('explore_back', page?.title || activeLabel)}
                title={getString('explore_back', page?.title || activeLabel)}
                onClick={explore.closeSeeAll}
                variant="secondary"
                size="sm"
              >
                <ArrowLeft className="rtl:-scale-x-100" />
              </IconButton>
              <h2 dir="auto" className="text-xl font-bold tracking-tight text-chrome-neutral-100">{seeAll.title}</h2>
            </div>
            {seeAllVideos.length > 0 && <VideoGrid videos={seeAllVideos} onPlay={onPlay} onAddToQueue={onAddToQueue} />}
            <ChannelPlaylistsGrid playlists={seeAll.playlists} />
            <div ref={sentinelRef} className="h-10" />
            {seeAll.loading && (
              <div className="flex justify-center py-6 text-chrome-neutral-500">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            )}
          </section>
        ) : loading ? (
          <VideoGrid loading skeletonCount={12} onPlay={onPlay} onAddToQueue={onAddToQueue} />
        ) : error ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-chrome-neutral-800 bg-surface-container-low p-8 text-center">
            {error === 'explore_unavailable_here' ? (
              <div>
                <h2 className="text-base font-medium text-chrome-neutral-200">{getString(error, activeLabel)}</h2>
                <p className="mt-1 text-sm text-chrome-neutral-400">{getString('explore_unavailable_subtitle')}</p>
              </div>
            ) : (
              <>
                <div>
                  <h2 className="text-base font-medium text-chrome-neutral-200">{getString(error)}</h2>
                  {error !== 'explore_rate_limited' && (
                    <p className="mt-1 text-sm text-chrome-neutral-400">{getString('explore_error_subtitle')}</p>
                  )}
                </div>
                <Button type="button" onClick={explore.refresh}>
                  <RotateCcw className="h-4 w-4" />
                  {getString('retry')}
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-10 pb-12">
            {shelves.map((shelf, index) => (
              <ExploreShelfSection
                key={`${shelf.title}-${index}`}
                shelf={shelf}
                whole={shelves.length === 1}
                onSeeAll={explore.openSeeAll}
                onPlay={onPlay}
                onAddToQueue={onAddToQueue}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

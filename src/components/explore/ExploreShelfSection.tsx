import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChannelPlaylistsGrid, ChannelShortsGrid } from '../channel/ChannelGrids';
import { ExploreGamesGrid } from './ExploreGamesGrid';
import { ShelfActionButton } from '../ui/ShelfActionButton';
import { ShowMoreButton } from '../ui/ShowMoreButton';
import { VideoGrid } from '../video/VideoGrid';
import { getString } from '../../lib/i18n/index';
import { seeAllPlaylistId } from '../../lib/useExplore';
import type { ExploreShelf, VideoSummary } from '../../types/video';

/** A shelf shows two rows; "See all" opens the rest, or "Show more" unfolds it where YouTube gives no See all. */
const SHELF_PREVIEW = 8;

type ExploreShelfSectionProps = {
  shelf: ExploreShelf;
  /** A page's only shelf shows everything it holds. */
  whole: boolean;
  onSeeAll: (shelf: ExploreShelf) => void;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
};

/** One Explore shelf: its title, its "See all", and its videos, Shorts, playlists and mixes, or games. */
export function ExploreShelfSection({ shelf, whole, onSeeAll, onPlay, onAddToQueue }: ExploreShelfSectionProps) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const folds = !whole && !shelf.more && Math.max(shelf.videos.length, shelf.playlists?.length ?? 0) > SHELF_PREVIEW;
  const preview = <T,>(items: T[]) => (whole || expanded ? items : items.slice(0, SHELF_PREVIEW));
  const playlistId = seeAllPlaylistId(shelf);
  const playlists = shelf.playlists ?? [];
  // ShortCard queues by identity, so the list keeps one across renders.
  const shorts = useMemo(() => (shelf.shorts ?? []).map((short) => ({ type: 'short' as const, ...short })), [shelf.shorts]);
  const games = shelf.games ?? [];

  return (
    <section className="flex flex-col">
      <div className="mb-3 flex items-center justify-between px-1">
        <h2 dir="auto" className="text-xl font-bold tracking-tight text-chrome-neutral-100">{shelf.title}</h2>
        {shelf.more && (
          <ShelfActionButton
            label={getString('explore_see_all')}
            onClick={() => (playlistId ? navigate(`/playlist/${playlistId}`) : onSeeAll(shelf))}
          />
        )}
      </div>
      {shelf.videos.length > 0 && (
        <VideoGrid videos={preview(shelf.videos)} onPlay={onPlay} onAddToQueue={onAddToQueue} />
      )}
      {shorts.length > 0 && <ChannelShortsGrid shorts={shorts} />}
      {playlists.length > 0 && <ChannelPlaylistsGrid playlists={preview(playlists)} />}
      {games.length > 0 && <ExploreGamesGrid games={games} />}
      {folds && (
        <ShowMoreButton
          expanded={expanded}
          label={getString(expanded ? 'search_shelf_show_less' : 'search_shelf_show_more')}
          onToggle={() => setExpanded((open) => !open)}
        />
      )}
    </section>
  );
}

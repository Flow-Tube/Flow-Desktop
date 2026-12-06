import { useNavigate } from 'react-router-dom';
import { ChannelPlaylistsGrid } from '../channel/ChannelGrids';
import { ShelfActionButton } from '../ui/ShelfActionButton';
import { VideoGrid } from '../video/VideoGrid';
import { getString } from '../../lib/i18n/index';
import { seeAllPlaylistId } from '../../lib/useExplore';
import type { ExploreShelf, VideoSummary } from '../../types/video';

/** A shelf shows two rows; "See all" opens the rest. */
const SHELF_PREVIEW = 8;

type ExploreShelfSectionProps = {
  shelf: ExploreShelf;
  /** A page's only shelf shows everything it holds. */
  whole: boolean;
  onSeeAll: (shelf: ExploreShelf) => void;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
};

/** One Explore shelf: its title, its "See all", and its videos or its playlist and mix cards. */
export function ExploreShelfSection({ shelf, whole, onSeeAll, onPlay, onAddToQueue }: ExploreShelfSectionProps) {
  const navigate = useNavigate();
  const preview = <T,>(items: T[]) => (whole ? items : items.slice(0, SHELF_PREVIEW));
  const playlistId = seeAllPlaylistId(shelf);
  const playlists = shelf.playlists ?? [];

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
      {playlists.length > 0 && <ChannelPlaylistsGrid playlists={preview(playlists)} />}
    </section>
  );
}

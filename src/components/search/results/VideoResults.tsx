import { useState } from 'react';
import { VideoCard } from '../../video/VideoCard';
import { VideoGrid } from '../../video/VideoGrid';
import { ShortsShelf } from '../../shelf/ShortsShelf';
import { PostShelf } from '../../shelf/PostShelf';
import { getString } from '../../../lib/i18n/index';
import { placeAmongVideos, type PlacedPostShelf, type PlacedShelf, type PlacedShortsShelf } from '../../../lib/searchResults';
import type { VideoSummary } from '../../../types/video';
import { ShelfHeader } from './ResultParts';
import { ShowMoreButton } from '../../ui/ShowMoreButton';

export type SearchLayout = 'list' | 'grid';

type Block =
  | ({ kind: 'shelf' } & PlacedShelf)
  | ({ kind: 'shorts' } & PlacedShortsShelf)
  | ({ kind: 'posts' } & PlacedPostShelf);

interface VideoResultsProps {
  videos: VideoSummary[];
  /** Every video id as it arrived, before filtering, so blocks keep their places. */
  order: string[];
  shelves?: PlacedShelf[];
  shortsShelves?: PlacedShortsShelf[];
  postShelves?: PlacedPostShelf[];
  layout: SearchLayout;
  query: string;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
}

function VideoRun({ videos, layout, query, onPlay, onAddToQueue }: Pick<VideoResultsProps, 'videos' | 'layout' | 'query' | 'onPlay' | 'onAddToQueue'>) {
  if (layout === 'grid') return <VideoGrid videos={videos} onPlay={onPlay} onAddToQueue={onAddToQueue} />;
  return (
    <div className="flex flex-col gap-1">
      {videos.map((video) => (
        <VideoCard key={video.id} video={video} variant="search" searchQuery={query} onPlay={onPlay} onAddToQueue={onAddToQueue} />
      ))}
    </div>
  );
}

/** "Latest from …" and the like, folded to YouTube's count until you ask for the rest. */
function VideoShelf({ shelf, ...run }: { shelf: PlacedShelf } & Pick<VideoResultsProps, 'layout' | 'query' | 'onPlay' | 'onAddToQueue'>) {
  const [expanded, setExpanded] = useState(false);
  const folds = shelf.collapsedCount != null && shelf.collapsedCount < shelf.videos.length;
  const videos = folds && !expanded ? shelf.videos.slice(0, shelf.collapsedCount ?? undefined) : shelf.videos;
  return (
    <section className="flex flex-col border-y border-outline-soft py-4">
      <ShelfHeader title={shelf.title} />
      <VideoRun videos={videos} {...run} />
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

/** Video results with YouTube's shelves and Shorts strips where it put them. */
export function VideoResults({ videos, order, shelves = [], shortsShelves = [], postShelves = [], layout, query, onPlay, onAddToQueue }: VideoResultsProps) {
  const blocks: Block[] = [
    ...shortsShelves.map((shelf): Block => ({ kind: 'shorts', ...shelf })),
    ...shelves.map((shelf): Block => ({ kind: 'shelf', ...shelf })),
    ...postShelves.map((shelf): Block => ({ kind: 'posts', ...shelf })),
  ];
  const run = { layout, query, onPlay, onAddToQueue };
  return (
    <div className="flex flex-col gap-6">
      {placeAmongVideos(order, videos, blocks).map((row, index) => {
        if (row.kind === 'videos') return <VideoRun key={`videos:${row.videos[0]?.id ?? index}`} videos={row.videos} {...run} />;
        const block = row.block;
        if (block.kind === 'posts') {
          return (
            <PostShelf
              key={`posts:${block.posts[0]?.id ?? index}`}
              title={block.title ?? getString('search_section_posts')}
              posts={block.posts}
            />
          );
        }
        return block.kind === 'shorts' ? (
          <ShortsShelf
            key={`shorts:${block.shorts[0]?.id ?? index}`}
            title={block.title ?? getString('search_section_shorts')}
            shorts={block.shorts}
            onPlay={onPlay}
          />
        ) : (
          <VideoShelf key={`shelf:${block.title}:${index}`} shelf={block} {...run} />
        );
      })}
    </div>
  );
}

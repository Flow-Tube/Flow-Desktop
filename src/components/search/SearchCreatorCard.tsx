import { useNavigate } from 'react-router-dom';
import { VideoCard } from '../video/VideoCard';
import { ShelfScroller } from '../ui/ShelfScroller';
import { SubscribeButton } from '../ui/SubscribeButton';
import { Button } from '../ui/Button';
import { ChannelLabel } from '../video/CardMeta';
import { upgradeAvatarUrl, avatarSize } from '../../lib/thumbnails';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import { getString } from '../../lib/i18n/index';
import type { SearchCreator } from '../../lib/searchResults';
import type { VideoSummary } from '../../types/video';
import { joinIsolated } from '../../lib/direction';

interface SearchCreatorCardProps {
  creator: SearchCreator;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue: (video: VideoSummary) => void;
}

/** A creator among the results, with their latest uploads under their name. */
export function SearchCreatorCard({ creator, onPlay, onAddToQueue }: SearchCreatorCardProps) {
  const { channel, latest } = creator;
  const navigate = useNavigate();
  const avatar = useProxiedImageUrl(upgradeAvatarUrl(channel.avatarUrl, avatarSize(64)));
  const open = () => navigate(`/channel/${channel.channelId}`);
  const subtitle = joinIsolated([channel.handle, channel.subscriberCountText, channel.videoCountText]);

  return (
    <section className="flex flex-col gap-4 rounded-2xl surface-panel p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={open}
          className="flex min-w-0 flex-1 items-center gap-3.5 rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-4"
        >
          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-surface-container-high sm:h-16 sm:w-16">
            {avatar ? <img src={avatar} alt={channel.name} className="h-full w-full object-cover" loading="lazy" /> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex text-base font-medium text-chrome-neutral-100">
              <ChannelLabel name={channel.name} verified={channel.isVerified} iconSize={15} />
            </span>
            <span className="line-clamp-1 text-sm text-chrome-neutral-400">
              {subtitle || getString('search_role_channel')}
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="tonal" size="sm" onClick={open} className="whitespace-nowrap">
            {getString('search_go_to_channel')}
          </Button>
          <SubscribeButton channelId={channel.channelId} channelName={channel.name} avatarUrl={channel.avatarUrl ?? undefined} />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-chrome-neutral-400">{latest.title}</h3>
        <ShelfScroller className="flex gap-4">
          {latest.videos.map((video) => (
            <div key={video.id} className="w-64 shrink-0">
              <VideoCard video={video} onPlay={onPlay} onAddToQueue={onAddToQueue} thumbnailWidth={256} />
            </div>
          ))}
        </ShelfScroller>
      </div>
    </section>
  );
}

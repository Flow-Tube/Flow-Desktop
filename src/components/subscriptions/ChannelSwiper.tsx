import type { SubscribedChannel } from '../../store/useSubscriptionStore';
import { QuickAccessAvatar } from './QuickAccessAvatar';
import { ShelfScroller } from '../ui/ShelfScroller';
import { useShelfWindow } from '../../lib/useShelfWindow';

export interface ChannelSwiperProps {
  channels: SubscribedChannel[];
  selectedChannelId?: string | null;
  channelsWithNewVideos?: Set<string>;
  onSelectChannel?: (channel: SubscribedChannel) => void;
}

export function ChannelSwiper({
  channels,
  selectedChannelId,
  channelsWithNewVideos,
  onSelectChannel,
}: ChannelSwiperProps) {
  // The picked channel can come from the side menu, so it is rendered however far along it is.
  const selectedIndex = selectedChannelId ? channels.findIndex((channel) => channel.id === selectedChannelId) : -1;
  const { count, onNearEnd } = useShelfWindow(channels.length, selectedIndex + 1);
  return (
    <ShelfScroller className="flex flex-row gap-4 py-4 snap-x" onNearEnd={onNearEnd}>
      {channels.slice(0, count).map((channel) => (
        <QuickAccessAvatar
          key={channel.id}
          name={channel.name}
          avatarUrl={channel.avatarUrl}
          active={selectedChannelId === channel.id}
          hasNewVideos={channelsWithNewVideos?.has(channel.id)}
          onClick={() => onSelectChannel?.(channel)}
        />
      ))}
    </ShelfScroller>
  );
}

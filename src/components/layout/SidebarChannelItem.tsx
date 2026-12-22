import { useState } from 'react';
import { Pin } from 'lucide-react';
import type { SubscribedChannel } from '../../store/useSubscriptionStore';
import { SidebarItem } from '../ui/SidebarItem';
import { AvatarMusicBadge } from '../ui/AvatarMusicBadge';
import type { MenuAnchor } from '../ui/AnchoredPortalMenu';
import { SubscriptionRailMenu } from './SubscriptionRailMenu';
import { ChannelTagsDialog } from '../subscriptions/ChannelTagsDialog';
import { growFromPoint } from '../../lib/direction';
import { getString } from '../../lib/i18n/index';
import { openInNewTab } from '../../lib/openTarget';
import { subscriptionRoute } from '../../lib/youtubeUrl';
import { upgradeAvatarUrl, avatarSize } from '../../lib/thumbnails';
import { useImageFallback } from '../../lib/useImageFallback';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';

function SidebarAvatar({ src, isMusic }: { src?: string | null; isMusic?: boolean }) {
  const imageSrc = useProxiedImageUrl(upgradeAvatarUrl(src, avatarSize(24)));
  const { src: displaySrc, onError } = useImageFallback([imageSrc]);

  return (
    <span className="relative block h-6 w-6 shrink-0">
      {displaySrc ? (
        <img src={displaySrc} alt="" className="h-6 w-6 rounded-full object-cover" onError={onError} />
      ) : (
        <span className="block h-6 w-6 rounded-full bg-surface-container-high" />
      )}
      {isMusic && <AvatarMusicBadge size="sm" />}
    </span>
  );
}

/** A followed channel in the side rail, with its right-click menu. */
export function SidebarChannelItem({
  channel,
  pinned,
  onNavigate,
}: {
  channel: SubscribedChannel;
  pinned: boolean;
  onNavigate?: () => void;
}) {
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const [tagsOpen, setTagsOpen] = useState(false);

  return (
    <>
      <SidebarItem
        to={subscriptionRoute(channel)}
        icon={<SidebarAvatar src={channel.avatarUrl} isMusic={channel.isMusic} />}
        label={channel.name}
        rightElement={pinned ? <Pin aria-label={getString('subscriptions_pinned')} className="h-3.5 w-3.5 text-chrome-neutral-400" /> : undefined}
        onClick={onNavigate}
        onOpenInNewTab={openInNewTab}
        onContextMenu={(point) => setMenuAnchor({ top: point.y, ...growFromPoint(point.x) })}
      />
      {menuAnchor && (
        <SubscriptionRailMenu
          channel={channel}
          pinned={pinned}
          anchor={menuAnchor}
          onClose={() => setMenuAnchor(null)}
          onEditTags={() => setTagsOpen(true)}
        />
      )}
      {tagsOpen && <ChannelTagsDialog channelId={channel.id} channelName={channel.name} onClose={() => setTagsOpen(false)} />}
    </>
  );
}

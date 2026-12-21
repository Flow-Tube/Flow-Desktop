import { useNavigate } from 'react-router-dom';
import { BellOff, BellRing, ListOrdered, Pin, PinOff, Tag, UserMinus } from 'lucide-react';
import type { SubscribedChannel } from '../../store/useSubscriptionStore';
import { useAppSettingsStore } from '../../store/useAppSettingsStore';
import { useNotificationStore } from '../../store/useNotificationStore';
import { MediaMenu, type MediaMenuAction } from '../ui/MediaMenu';
import type { MenuAnchor } from '../ui/AnchoredPortalMenu';
import { SETTINGS } from '../../lib/settings/schema';
import { getString } from '../../lib/i18n/index';
import { unsubscribeWithUndo } from '../../lib/subscriptionActions';
import { SUBSCRIPTION_SORT_OPTIONS } from '../../lib/subscriptionSort';
import { useSubscriptionOrder } from '../../lib/useSubscriptionOrder';
import { showsTags, useOrganizeMode } from '../../lib/subscriptionOrganizeMode';
import { avatarSize, upgradeAvatarUrl } from '../../lib/thumbnails';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';

/**
 * A followed channel's menu in the side rail (#795): pin, its notifications, the rail's sort and
 * unsubscribe with Undo, the same actions the Subscriptions page and the Subscribe button offer.
 */
export function SubscriptionRailMenu({
  channel,
  pinned,
  anchor,
  onClose,
  onEditTags,
}: {
  channel: SubscribedChannel;
  pinned: boolean;
  anchor: MenuAnchor;
  onClose: () => void;
  /** Opens the channel's tags; the menu closes first, so whoever opened it keeps the dialog. */
  onEditTags: () => void;
}) {
  const navigate = useNavigate();
  const { sortMode, setSortMode, togglePin } = useSubscriptionOrder();
  const notificationsOn = useNotificationStore((state) => state.channelNotifications[channel.id] !== false);
  const allNotificationsOn = useAppSettingsStore((state) => state.values[SETTINGS.NOTIFICATIONS_ENABLED] !== 'false');
  const avatar = useProxiedImageUrl(upgradeAvatarUrl(channel.avatarUrl, avatarSize(40)));
  const tagsShown = showsTags(useOrganizeMode());

  const actions: MediaMenuAction[] = [
    {
      id: 'pin',
      label: getString(pinned ? 'subscriptions_unpin' : 'subscriptions_pin'),
      icon: pinned ? <PinOff size={16} /> : <Pin size={16} />,
      group: 'library',
      onSelect: () => togglePin(channel.id),
    },
    {
      id: 'notifications',
      label: getString('subscription_notifications_label'),
      icon: notificationsOn ? <BellRing size={16} /> : <BellOff size={16} />,
      group: 'library',
      active: notificationsOn,
      onSelect: () => useNotificationStore.getState().setChannelNotification(channel.id, !notificationsOn),
    },
    ...(tagsShown
      ? [{
        id: 'tags',
        label: getString('channel_tags'),
        icon: <Tag size={16} />,
        group: 'library',
        onSelect: onEditTags,
      } satisfies MediaMenuAction]
      : []),
    ...SUBSCRIPTION_SORT_OPTIONS.map(
      (option): MediaMenuAction => ({
        id: `sort-${option.value || 'default'}`,
        label: getString(option.label),
        icon: <ListOrdered size={16} />,
        group: 'go',
        choice: true,
        active: sortMode === option.value,
        onSelect: () => setSortMode(option.value),
      }),
    ),
    {
      id: 'unsubscribe',
      label: getString('subscriptions_unsubscribe'),
      icon: <UserMinus size={16} />,
      group: 'feed',
      danger: true,
      onSelect: () => unsubscribeWithUndo(channel.id, { learn: !channel.isMusic }),
    },
  ];

  return (
    <MediaMenu
      anchor={anchor}
      onClose={onClose}
      className="z-[70]"
      header={{ title: channel.name, image: avatar, imageShape: 'square' }}
      actions={actions}
      groupLabels={{ go: getString('subscriptions_sort_label') }}
      note={
        allNotificationsOn
          ? null
          : {
              title: getString('subscription_notifications_master_off'),
              body: (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/settings', { state: { settingsCategory: 'subscriptions' } });
                  }}
                  className="font-medium text-chrome-neutral-200 underline underline-offset-2 transition-colors duration-200 ease-out hover:text-chrome-neutral-100"
                >
                  {getString('subscription_notifications_open_settings')}
                </button>
              ),
            }
      }
    />
  );
}

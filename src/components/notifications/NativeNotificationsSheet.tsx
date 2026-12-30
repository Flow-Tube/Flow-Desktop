import { getString } from "../../lib/i18n/index";
import type { NotificationRecord } from "../../lib/api/notifications";
import { useNativeListSheet, type ListSheetRow } from "../../lib/nativeListSheet";
import { BUCKET_TITLES, groupNotifications, notificationKindLabel, notificationTimeLabel } from "../../lib/notificationGrouping";
import { joinIsolated } from "../../lib/direction";
import { isTitleId } from "../../lib/titleId";

const HEIGHT = 440;

interface NativeNotificationsSheetProps {
  notifications: NotificationRecord[];
  onOpen: (notification: NotificationRecord) => void;
  onDismiss: (notification: NotificationRecord) => void;
  onSave: (notification: NotificationRecord) => void;
  onAddToPlaylist: (notification: NotificationRecord) => void;
  onClear: () => void;
  onClose: () => void;
}

/** The notifications on iOS: a glass sheet whose rows swipe or long-press to save to Watch Later, any playlist, or remove. */
export function NativeNotificationsSheet({
  notifications,
  onOpen,
  onDismiss,
  onSave,
  onAddToPlaylist,
  onClear,
  onClose,
}: NativeNotificationsSheetProps) {
  const toRow = (notification: NotificationRecord): ListSheetRow => ({
    id: String(notification.id),
    title: notification.title,
    subtitle: joinIsolated(
      [notification.channelName, notificationKindLabel(notification.kind), notificationTimeLabel(notification.createdAt)],
      " · ",
    ),
    image: notification.thumbnailUrl,
    symbol: "bell",
    shape: "landscape",
    mark: notification.isRead ? undefined : "unread",
    onPress: () => onOpen(notification),
    swipe: [
      { id: "dismiss", label: getString("notifications_dismiss"), symbol: "trash", onPress: () => onDismiss(notification) },
      // Movies and series have their own list, not Watch later or video playlists.
      ...(isTitleId(notification.videoId)
        ? []
        : [
            {
              id: "playlist",
              label: getString("video_add_to_playlist"),
              symbol: "text.badge.plus",
              onPress: () => onAddToPlaylist(notification),
            },
            {
              id: "save",
              label: getString("notifications_save_to_watch_later"),
              symbol: "clock",
              onPress: () => onSave(notification),
            },
          ]),
    ],
  });

  useNativeListSheet(
    {
      title: getString("notifications_title"),
      height: HEIGHT,
      leading: notifications.length > 0 ? { id: "clear", label: getString("notifications_clear_all"), onPress: onClear } : null,
      empty: { title: getString("notifications_empty_title"), body: getString("notifications_empty_body") },
      sections: groupNotifications(notifications).map((group) => ({
        id: group.key,
        title: getString(BUCKET_TITLES[group.key]),
        rows: group.items.map(toRow),
      })),
    },
    onClose,
  );
  return null;
}

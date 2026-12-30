import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, BellOff, Clock3, ListPlus, X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { AnchoredPortalMenu, type MenuAnchor } from "../ui/AnchoredPortalMenu";
import { useNotificationStore } from "../../store/useNotificationStore";
import {
  onNewNotifications,
  onNotificationActivated,
  type NotificationRecord,
} from "../../lib/api/notifications";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { prefetchStreamInfo } from "../../lib/streamResolution";
import { isTitleId } from "../../lib/titleId";
import { titleIdPath } from "../../lib/titles/paths";
import { getString } from "../../lib/i18n/index";
import {
  BUCKET_TITLES,
  groupNotifications,
  notificationActivationRoute,
  notificationKindLabel,
  notificationRoute,
  notificationTimeLabel,
} from "../../lib/notificationGrouping";
import { showSaveFailedToast, showSaveToast } from "../../lib/saveToast";
import { onNotificationAction, type NotificationActionPayload } from "../../lib/iosNotifications";
import { createStoredPlaylist } from "../../lib/playlistLibrary";
import { setVideoInPlaylist } from "../../lib/playlistMembership";
import { noteVideoSaved } from "../../lib/videoSaved";
import { usePlaylistModalStore } from "../../store/usePlaylistModalStore";
import { useUiStore } from "../../store/useUiStore";
import { useUpcomingReminderStore } from "../../store/useUpcomingReminderStore";
import { useWatchLaterStore } from "../../store/useWatchLaterStore";
import type { VideoSummary } from "../../types/video";
import { alignToEnd } from "../../lib/direction";
import { joinIsolated } from "../../lib/direction";

function NotificationThumbnail({ src, alt }: { src: string | null; alt: string }) {
  const imageSrc = useProxiedImageUrl(src);
  if (!imageSrc) {
    return <div className="h-full w-full bg-surface-container-highest" />;
  }
  return <img src={imageSrc} alt={alt} className="h-full w-full object-cover" loading="lazy" />;
}

function notificationVideo(notification: NotificationRecord): VideoSummary {
  return {
    id: notification.videoId,
    title: notification.title,
    channelName: notification.channelName,
    channelId: notification.channelId,
    thumbnailUrl: notification.thumbnailUrl,
    publishedText: notification.publishedText,
  };
}

function NotificationItem({
  notification,
  onOpen,
  onDismiss,
  onSave,
  onAddToPlaylist,
}: {
  notification: NotificationRecord;
  onOpen: (notification: NotificationRecord) => void;
  onDismiss: (notification: NotificationRecord) => void;
  onSave: (notification: NotificationRecord) => void;
  onAddToPlaylist: (notification: NotificationRecord) => void;
}) {
  const kindLabel = notificationKindLabel(notification.kind);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(notification)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(notification);
        }
      }}
      className={`group flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors duration-200 ease-out hover:bg-surface-container ${
        notification.isRead ? "" : "bg-[var(--color-primary)]/5"
      }`}
    >
      <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-surface-container-high">
        <NotificationThumbnail src={notification.thumbnailUrl} alt={notification.title} />
      </div>

      <div className="min-w-0 flex-1">
        <p dir="auto"
          className={`line-clamp-2 text-sm text-chrome-neutral-100 ${
            notification.isRead ? "font-normal" : "font-semibold"
          }`}
        >
          {notification.title}
        </p>
        <p className="mt-1 line-clamp-1 text-xs text-chrome-neutral-400">
          {joinIsolated([notification.channelName, kindLabel, notificationTimeLabel(notification.createdAt)])}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 self-center">
        {!notification.isRead && (
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
        )}
        {isTitleId(notification.videoId) ? null : (
          <>
            <button
              type="button"
              title={getString("notifications_save_to_watch_later")}
              aria-label={getString("notifications_save_to_watch_later")}
              onClick={(event) => {
                event.stopPropagation();
                onSave(notification);
              }}
              className="grid h-7 w-7 place-items-center rounded-full text-chrome-neutral-500 opacity-0 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover:opacity-100"
            >
              <Clock3 size={15} />
            </button>
            <button
              type="button"
              title={getString("video_add_to_playlist")}
              aria-label={getString("video_add_to_playlist")}
              onClick={(event) => {
                event.stopPropagation();
                onAddToPlaylist(notification);
              }}
              className="grid h-7 w-7 place-items-center rounded-full text-chrome-neutral-500 opacity-0 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover:opacity-100"
            >
              <ListPlus size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          title={getString("notifications_dismiss")}
          aria-label={getString("notifications_dismiss")}
          onClick={(event) => {
            event.stopPropagation();
            onDismiss(notification);
          }}
          className="grid h-7 w-7 place-items-center rounded-full text-chrome-neutral-500 opacity-0 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary group-hover:opacity-100"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

export function NotificationsBell() {
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);

  const notifications = useNotificationStore((state) => state.notifications);
  const unreadCount = useNotificationStore((state) => state.unreadCount);
  const loadNotifications = useNotificationStore((state) => state.loadNotifications);
  const prependNotifications = useNotificationStore((state) => state.prependNotifications);
  const markAllRead = useNotificationStore((state) => state.markAllRead);
  const removeNotification = useNotificationStore((state) => state.removeNotification);
  const restoreRemoved = useNotificationStore((state) => state.restoreRemoved);
  const clearAll = useNotificationStore((state) => state.clearAll);
  const loadReminders = useUpcomingReminderStore((state) => state.load);
  const forgetReminders = useUpcomingReminderStore((state) => state.forget);

  useEffect(() => {
    void loadNotifications();
    void loadReminders();
    let unlisten: (() => void) | undefined;
    let active = true;
    void onNewNotifications((records) => {
      prependNotifications(records);
      forgetReminders(records.filter((record) => record.kind === "UPCOMING_LIVE").map((record) => record.videoId));
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [loadNotifications, loadReminders, forgetReminders, prependNotifications]);

  // Clicking a native system toast opens and plays that video (or Short) in the app.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void onNotificationActivated((videoId) => {
      void (async () => {
        const title = titleIdPath(videoId);
        if (title) {
          navigate(title);
          return;
        }
        let list = useNotificationStore.getState().notifications;
        if (!list.some((item) => item.videoId === videoId)) {
          await loadNotifications();
          list = useNotificationStore.getState().notifications;
        }
        prefetchStreamInfo(videoId);
        navigate(notificationActivationRoute(videoId, list));
      })();
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [loadNotifications, navigate]);

  const open = anchor !== null;

  const closePanel = useCallback(() => {
    setAnchor(null);
    void markAllRead();
  }, [markAllRead]);

  const toggle = useCallback(() => {
    if (open) {
      closePanel();
      return;
    }
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) setAnchor({ top: rect.bottom + 8, ...alignToEnd(rect) });
  }, [open, closePanel]);

  const handleOpen = useCallback(
    (notification: NotificationRecord) => {
      closePanel();
      if (!isTitleId(notification.videoId)) prefetchStreamInfo(notification.videoId);
      navigate(notificationRoute(notification));
    },
    [closePanel, navigate],
  );

  const handleDismiss = useCallback(
    (notification: NotificationRecord) => {
      void removeNotification(notification.id);
      useUiStore.getState().showToast({
        message: getString("notifications_removed"),
        actions: [{ label: getString("undo"), onSelect: () => void restoreRemoved(notification) }],
      });
    },
    [removeNotification, restoreRemoved],
  );

  const handleSaveVideo = useCallback(async (video: VideoSummary) => {
    const watchLater = useWatchLaterStore.getState();
    const item = { title: video.title, image: video.thumbnailUrl, shape: "landscape" as const };
    const destination = { kind: "watchLater" as const };
    try {
      await watchLater.add(video);
      showSaveToast({ destination, item, undo: () => watchLater.remove(video.id) });
    } catch (error) {
      console.error("Failed to save the notification's video", error);
      showSaveFailedToast({ destination, item });
    }
  }, []);

  const handleSave = useCallback(
    async (notification: NotificationRecord) => {
      await handleSaveVideo(notificationVideo(notification));
    },
    [handleSaveVideo],
  );

  const handleCreatePlaylistWithVideo = useCallback(async (video: VideoSummary, rawName: string) => {
    const name = rawName.trim();
    if (!name) {
      usePlaylistModalStore.getState().openAddToPlaylist(video);
      return;
    }
    const item = { title: video.title, image: video.thumbnailUrl, shape: "landscape" as const };
    try {
      const playlist = await createStoredPlaylist(name);
      await setVideoInPlaylist(playlist.id, video, true);
      noteVideoSaved(video);
      showSaveToast({
        destination: { kind: "playlist", id: playlist.id, name: playlist.name },
        item,
        undo: () => setVideoInPlaylist(playlist.id, video, false),
      });
    } catch (error) {
      console.error("Failed to create playlist from notification action", error);
      showSaveFailedToast({ destination: { kind: "playlist", id: "", name }, item });
    }
  }, []);

  // Quick actions triggered from iOS system notifications (Watch Later, Add to playlist, New playlist).
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    const videoFromAction = (payload: NotificationActionPayload): VideoSummary => {
      const existing = useNotificationStore.getState().notifications.find((n) => n.videoId === payload.videoId);
      return {
        id: payload.videoId,
        title: payload.title || existing?.title || payload.videoId,
        channelName: payload.channelName || existing?.channelName || "",
        channelId: payload.channelId ?? existing?.channelId ?? null,
        thumbnailUrl:
          payload.thumbnailUrl ?? existing?.thumbnailUrl ?? `https://i.ytimg.com/vi/${payload.videoId}/hqdefault.jpg`,
        publishedText: payload.publishedText ?? existing?.publishedText ?? null,
      };
    };
    void onNotificationAction((payload) => {
      if (isTitleId(payload.videoId)) return;
      const video = videoFromAction(payload);
      if (payload.action === "watch_later") {
        void handleSaveVideo(video);
      } else if (payload.action === "add_to_playlist") {
        usePlaylistModalStore.getState().openAddToPlaylist(video);
      } else if (payload.action === "new_playlist") {
        void handleCreatePlaylistWithVideo(video, payload.playlistName ?? "");
      }
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [handleCreatePlaylistWithVideo, handleSaveVideo]);

  const handleAddToPlaylist = useCallback(
    (notification: NotificationRecord) => {
      closePanel();
      usePlaylistModalStore.getState().openAddToPlaylist(notificationVideo(notification));
    },
    [closePanel],
  );

  const groups = useMemo(() => groupNotifications(notifications), [notifications]);
  const badge = unreadCount > 9 ? "9+" : String(unreadCount);

  return (
    <>
      <div className="relative" ref={wrapRef}>
        <IconButton
          title={getString("notifications_title")}
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <Bell />
        </IconButton>
        {unreadCount > 0 && (
          <span className="pointer-events-none absolute end-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[10px] font-semibold leading-none text-[var(--color-on-primary)]">
            {badge}
          </span>
        )}
      </div>

      {open && anchor && (
        <AnchoredPortalMenu
          anchor={anchor}
          onClose={closePanel}
          closeOnScroll={false}
          className="z-[70] flex max-h-[70vh] w-[22rem] flex-col overflow-hidden rounded-2xl border border-outline-soft bg-surface-container-high"
        >
          <div className="flex items-center justify-between border-b border-outline-soft px-4 py-3">
            <h2 className="text-base font-medium text-chrome-neutral-200">
              {getString("notifications_title")}
            </h2>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => void clearAll()}
                className="rounded-full px-2 py-1 text-xs font-medium text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-200"
              >
                {getString("notifications_clear_all")}
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <BellOff className="mb-3 text-chrome-neutral-600" size={32} />
                <h3 className="text-sm font-medium text-chrome-neutral-200">
                  {getString("notifications_empty_title")}
                </h3>
                <p className="mt-1 max-w-[16rem] text-xs text-chrome-neutral-400">
                  {getString("notifications_empty_body")}
                </p>
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.key}>
                  <div className="sticky top-0 z-10 bg-surface-container-high px-4 py-2 text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">
                    {getString(BUCKET_TITLES[group.key])}
                  </div>
                  <div className="divide-y divide-chrome-neutral-800/60">
                    {group.items.map((notification) => (
                      <NotificationItem
                        key={notification.id}
                        notification={notification}
                        onOpen={handleOpen}
                        onDismiss={handleDismiss}
                        onSave={(item) => void handleSave(item)}
                        onAddToPlaylist={handleAddToPlaylist}
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </AnchoredPortalMenu>
      )}
    </>
  );
}

export default NotificationsBell;

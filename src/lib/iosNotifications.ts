import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invokeBackend } from "./api/errors";

const DOWNLOAD_NOTIFICATION_TAPPED_EVENT = "notifications://download";
const NOTIFICATION_ACTION_EVENT = "notifications://action";

export type NotificationPlaylistAction = "watch_later" | "add_to_playlist" | "new_playlist";

export interface NotificationActionPayload {
  action: NotificationPlaylistAction;
  videoId: string;
  title: string;
  channelName: string;
  channelId: string | null;
  thumbnailUrl: string | null;
  publishedText: string | null;
  playlistName: string | null;
}

const VALID_ACTIONS = new Set<NotificationPlaylistAction>(["watch_later", "add_to_playlist", "new_playlist"]);

export function parseNotificationAction(raw: string | null | undefined): NotificationActionPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const action = typeof parsed.action === "string" ? parsed.action : "";
    const videoId = typeof parsed.videoId === "string" ? parsed.videoId.trim() : "";
    if (!VALID_ACTIONS.has(action as NotificationPlaylistAction) || !videoId) return null;
    const text = (key: string): string | null => {
      const value = parsed[key];
      return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
    };
    return {
      action: action as NotificationPlaylistAction,
      videoId,
      title: text("title") ?? "",
      channelName: text("channelName") ?? "",
      channelId: text("channelId"),
      thumbnailUrl: text("thumbnailUrl"),
      publishedText: text("publishedText"),
      playlistName: text("playlistName"),
    };
  } catch {
    return null;
  }
}

/**
 * Listens for quick actions triggered on iOS system upload notifications (Watch Later, Add to playlist,
 * or New playlist). Drains any pending action captured on cold start before listening for future ones.
 */
export async function onNotificationAction(
  callback: (payload: NotificationActionPayload) => void,
  listenForActions: (onAction: () => void) => Promise<UnlistenFn> = (onAction) =>
    listen(NOTIFICATION_ACTION_EVENT, onAction),
): Promise<UnlistenFn> {
  const take = async () => {
    try {
      const raw = await invokeBackend<string | null>("ios_take_notification_action");
      const parsed = parseNotificationAction(raw);
      if (parsed) callback(parsed);
    } catch {
      // Non-iOS environments do not expose this command.
    }
  };
  try {
    const unlisten = await listenForActions(() => void take());
    await take();
    return unlisten;
  } catch {
    // Non-Tauri environments (unit tests, plain browsers) do not expose Tauri event internals.
    return () => {};
  }
}

/**
 * Hands over the video of a tapped notification. A tap can start the app long before the page listens, so
 * the app keeps the video until it is taken; the event only says that there is one.
 */
export async function onNotificationTapped(
  listenForTaps: (onTap: () => void) => Promise<UnlistenFn>,
  callback: (videoId: string) => void,
): Promise<UnlistenFn> {
  const take = async () => {
    try {
      const videoId = await invokeBackend<string | null>("ios_take_notification_tap");
      if (videoId) callback(videoId);
    } catch (error) {
      console.error("Failed to open the tapped notification", error);
    }
  };
  const unlisten = await listenForTaps(() => void take());
  await take();
  return unlisten;
}

/** Syncs the download progress notification preference and app language to the iOS native bridge. */
export function syncDownloadNotificationConfig(enabled: boolean, language: string): void {
  void invokeBackend<void>("ios_set_download_notifications_config", { enabled, language }).catch(() => {});
}

/** Listens for taps on iOS download progress/completion notifications and hands over the download id. */
export async function onDownloadNotificationTapped(callback: (downloadId: string) => void): Promise<UnlistenFn> {
  const take = async () => {
    try {
      const id = await invokeBackend<string | null>("ios_take_download_notification_tap");
      if (id) callback(id);
    } catch {
      // Non-iOS environments do not expose this command.
    }
  };
  const unlisten = await listen(DOWNLOAD_NOTIFICATION_TAPPED_EVENT, () => void take());
  await take();
  return unlisten;
}

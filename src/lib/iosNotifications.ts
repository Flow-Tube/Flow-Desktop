import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invokeBackend } from "./api/errors";

const DOWNLOAD_NOTIFICATION_TAPPED_EVENT = "notifications://download";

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

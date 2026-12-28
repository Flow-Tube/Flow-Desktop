import { showDownloadNotification } from "./api/downloads";
import { isNativeGlassEnabled } from "./nativeGlass";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/** A system notification for a download that ended while Flow was in the
 *  background, when the user wants them. On iOS, native progress + completion
 *  notifications are driven directly from Rust (`ios_notifications.rs`). */
export function notifyDownloadInBackground(title: string, body: string): void {
  if (isNativeGlassEnabled()) return;
  const enabled = useAppSettingsStore.getState().values[SETTINGS.DOWNLOAD_NOTIFICATIONS] !== "false";
  if (!enabled || document.hasFocus()) return;
  void showDownloadNotification(title, body).catch(() => {});
}

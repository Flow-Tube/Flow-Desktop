import type { LinkedStatus } from "../api/linked";
import { getString } from "../i18n/index";
import { formatYouTubeRelativeTime } from "../publishedDate";
import { syncErrorMessage } from "../syncErrors";

export interface LastSyncText {
  text: string;
  /** A run since then reached nobody: no member on this network, or no answer from the server. */
  hint: string | null;
}

/**
 * When this device last synced, for Linked devices. The time is the last real exchange, so a run
 * that reached nobody, such as at launch on another network, doesn't move it (#936).
 */
export function lastSyncText(status: LinkedStatus, syncing: boolean): LastSyncText {
  if (syncing) return { text: getString("linked_syncing"), hint: null };
  const last = status.lastSync;
  if (last?.error) return { text: getString("linked_sync_failed", syncErrorMessage(last.error, null)), hint: null };
  const text = status.syncedMs == null
    ? getString("linked_never_synced")
    : getString("linked_last_sync", formatYouTubeRelativeTime(status.syncedMs));
  if (!last) return { text, hint: null };
  const tried = formatYouTubeRelativeTime(last.atMs);
  if (status.kind === "lan" && !status.nearby) return { text, hint: getString("linked_tried_no_device", tried) };
  if (status.kind === "server" && !last.storeAnswered) return { text, hint: getString("linked_tried_server", tried) };
  return { text, hint: null };
}

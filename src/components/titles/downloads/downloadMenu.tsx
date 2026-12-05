import { FolderOpen, Pause, Play, RotateCcw, Trash2, X } from "lucide-react";

import type { SavedTitle, TitleDownloadProgress } from "../../../lib/api/titleDownloads";
import { getString } from "../../../lib/i18n/index";
import type { useTitleDownloadActions } from "../../../lib/titles/useTitleDownloadState";
import type { MediaMenuAction } from "../../ui/MediaMenu";

/** The menu of a saved title or a running download. */
export function downloadMenuActions(
  saved: SavedTitle | null,
  job: TitleDownloadProgress | null,
  actions: ReturnType<typeof useTitleDownloadActions>,
): MediaMenuAction[] {
  if (job) {
    const stopped = job.status === "paused" || job.status === "failed";
    return [
      stopped
        ? { id: "resume", label: getString(job.status === "failed" ? "titles_download_retry" : "titles_download_resume"), icon: job.status === "failed" ? <RotateCcw size={18} /> : <Play size={18} />, onSelect: () => actions.resume(job.id) }
        : { id: "pause", label: getString("titles_download_pause"), icon: <Pause size={18} />, onSelect: () => actions.pause(job.id) },
      { id: "cancel", label: getString("titles_download_cancel"), icon: <X size={18} />, danger: true, onSelect: () => actions.cancel(job.id) },
    ];
  }
  if (!saved) return [];
  return [
    { id: "reveal", label: getString("titles_download_reveal"), icon: <FolderOpen size={18} />, onSelect: () => actions.reveal(saved.mediaId) },
    { id: "delete", label: getString("titles_download_delete"), icon: <Trash2 size={18} />, danger: true, onSelect: () => actions.remove([saved.mediaId]) },
  ];
}

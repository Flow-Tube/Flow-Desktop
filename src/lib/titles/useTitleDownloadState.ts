import { useCallback } from "react";

import { revealSavedTitle, type SavedTitle, type TitleDownloadProgress } from "../api/titleDownloads";
import { getString } from "../i18n/index";
import { jobOf, savedTitleOf, useTitleDownloadsStore } from "../../store/useTitleDownloadsStore";
import { useUiStore } from "../../store/useUiStore";

/** A movie's or episode's download: its saved copy, or the job still running for it. */
export function useTitleDownloadState(mediaId: string): { saved: SavedTitle | null; job: TitleDownloadProgress | null } {
  const saved = useTitleDownloadsStore((s) => savedTitleOf(s.saved, mediaId));
  const job = useTitleDownloadsStore((s) => jobOf(s.jobs, mediaId));
  return { saved, job };
}

/** How far a download is, 0 to 1, when known. */
export function jobFraction(job: TitleDownloadProgress): number | null {
  if (job.fraction !== null) return job.fraction;
  return job.totalBytes ? Math.min(1, job.bytes / job.totalBytes) : null;
}

/** What can be done to a saved title or a running job: reveal, delete, pause, resume, cancel. */
export function useTitleDownloadActions() {
  // Read at the moment of the action, so no card re-renders on every progress tick.
  const store = useTitleDownloadsStore.getState;
  const showToast = useUiStore((s) => s.showToast);
  const fail = useCallback(() => showToast({ variant: "error", message: getString("titles_download_action_failed") }), [showToast]);
  return {
    reveal: (mediaId: string) => void revealSavedTitle(mediaId).catch(fail),
    remove: (mediaIds: string[]) =>
      void store()
        .remove(mediaIds)
        .then(() => showToast({ variant: "success", message: getString("titles_download_deleted") }))
        .catch(fail),
    pause: (id: string) => void store().pause(id).catch(fail),
    resume: (id: string) => void store().resume(id).catch(fail),
    cancel: (id: string) => void store().cancel(id).catch(fail),
  };
}

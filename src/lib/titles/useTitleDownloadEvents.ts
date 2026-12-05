import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";

import { isTauriEnv } from "../api/env";
import { cleanupWatchedTitles, findEarlierTitleDownloads, TITLE_DOWNLOAD_EVENT, titleDownloadProgress, type TitleDownloadProgress } from "../api/titleDownloads";
import { SETTINGS } from "../settings/schema";
import { useBoolPref } from "../usePreference";
import { notifyDownloadInBackground } from "../downloadNotifications";
import { getString } from "../i18n/index";
import { useTitleDownloadsStore } from "../../store/useTitleDownloadsStore";

function onProgress(progress: TitleDownloadProgress): void {
  useTitleDownloadsStore.getState().update(progress);
  const name = progress.episodeName ? `${progress.title} · ${progress.episodeName}` : progress.title;
  if (progress.status === "completed") notifyDownloadInBackground(getString("download_notification_complete"), name);
  else if (progress.status === "failed") notifyDownloadInBackground(getString("download_notification_failed"), name);
}

let scanned = false;

/** Once a run, lists files in the download folder the saved list doesn't have yet. */
function scanDownloadFolder(): void {
  if (scanned) return;
  scanned = true;
  void findEarlierTitleDownloads()
    .then((found) => {
      if (found > 0) void useTitleDownloadsStore.getState().load();
    })
    .catch(() => undefined);
}

const CLEANUP_EVERY_MS = 60 * 60 * 1000;

/** With "Delete after watching" on, removes watched downloads now and every hour. */
function useDeleteAfterWatching(enabled: boolean): void {
  const [on] = useBoolPref(SETTINGS.TITLES_DOWNLOAD_DELETE_WATCHED, false);
  useEffect(() => {
    if (!enabled || !on) return;
    const run = () =>
      void cleanupWatchedTitles()
        .then((deleted) => {
          if (deleted > 0) void useTitleDownloadsStore.getState().load();
        })
        .catch(() => undefined);
    run();
    const timer = window.setInterval(run, CLEANUP_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [enabled, on]);
}

/** Follows Movies & TV downloads, loads the saved ones, picks up jobs a previous run left, and finds saved files the list lost. */
export function useTitleDownloadEvents(enabled: boolean): void {
  useDeleteAfterWatching(enabled);
  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void isTauriEnv().then(async (tauri) => {
      if (!tauri) return;
      const stop = await listen<TitleDownloadProgress>(TITLE_DOWNLOAD_EVENT, (event) => onProgress(event.payload));
      if (disposed) {
        stop();
        return;
      }
      unlisten = stop;
      void useTitleDownloadsStore.getState().load().catch(() => undefined);
      const unfinished = await titleDownloadProgress().catch(() => []);
      for (const progress of unfinished) useTitleDownloadsStore.getState().update(progress);
      scanDownloadFolder();
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [enabled]);
}

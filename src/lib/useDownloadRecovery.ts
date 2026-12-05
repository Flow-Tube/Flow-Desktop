import { useCallback, useState } from "react";
import { findEarlierDownloads, retagOlderDownloads } from "./api/downloads";
import { findEarlierTitleDownloads } from "./api/titleDownloads";
import { getPlural, getString } from "./i18n/index";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useDownloadsLibraryStore } from "../store/useDownloadsLibraryStore";
import { useTitleDownloadsStore } from "../store/useTitleDownloadsStore";
import { useUiStore } from "../store/useUiStore";

/** Finding files the library lost (Movies & TV ones too while it is on), and tagging older ones, one pass at a time. */
export function useDownloadRecovery() {
  const [running, setRunning] = useState<"find" | "retag" | null>(null);

  const findEarlier = useCallback(async () => {
    const { showToast } = useUiStore.getState();
    const { values } = useAppSettingsStore.getState();
    setRunning("find");
    try {
      const titlesOn = values[SETTINGS.TITLES_ENABLED] === "true";
      const [found, titles] = await Promise.all([
        findEarlierDownloads(values[SETTINGS.DOWNLOAD_LOCATION] || null, values[SETTINGS.MUSIC_DOWNLOAD_LOCATION] || null),
        titlesOn ? findEarlierTitleDownloads() : Promise.resolve(0),
      ]);
      await Promise.all([useDownloadsLibraryStore.getState().load(), titlesOn ? useTitleDownloadsStore.getState().load() : null]);
      showToast({
        variant: found + titles > 0 ? "success" : "info",
        message: found + titles > 0 ? getPlural("downloads_recovered", found + titles) : getString("downloads_recovered_none"),
      });
    } catch (error) {
      console.error("Failed to search for earlier downloads", error);
      showToast({ variant: "error", message: getString("downloads_recover_failed") });
    } finally {
      setRunning(null);
    }
  }, []);

  const retag = useCallback(async () => {
    const { showToast } = useUiStore.getState();
    setRunning("retag");
    try {
      const result = await retagOlderDownloads();
      showToast({ message: getString("downloads_retag_result", result.tagged, result.skipped) });
    } catch (error) {
      console.error("Failed to tag older downloads", error);
      showToast({ variant: "error", message: getString("downloads_retag_failed") });
    } finally {
      setRunning(null);
    }
  }, []);

  return { running, findEarlier, retag };
}

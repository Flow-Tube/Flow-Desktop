import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useDownloadStore } from "../store/useDownloadStore";
import { useUiStore } from "../store/useUiStore";
import type { SongItem } from "../types/music";
import type { VideoSummary } from "../types/video";
import { pauseDownload, resumeDownload, type StartDownloadRequest } from "./api/downloads";
import { startMusicDownload, startVideoDownload } from "./downloadActions";
import { getString } from "./i18n/index";
import { isOnMobileData, isOnWifi, onNetworkChange } from "./nativeNetwork";
import { SETTINGS } from "./settings/schema";

const isOn = (key: typeof SETTINGS.DOWNLOAD_WIFI_ONLY | typeof SETTINGS.DOWNLOAD_ASK_EVERY_TIME, fallback: boolean) =>
  (useAppSettingsStore.getState().values[key] ?? String(fallback)) === "true";

const waitsForWifi = () => isOn(SETTINGS.DOWNLOAD_WIFI_ONLY, false) && isOnMobileData();

/** Downloads this paused because Wi-Fi went away, to carry on once it is back. */
const pausedForWifi = new Set<string>();

/**
 * Called with every download as it is started. On mobile data with "Wi-Fi only" on, it goes into the
 * list paused and starts by itself on Wi-Fi.
 */
export function noteDownloadStarted(id: string, request: StartDownloadRequest): void {
  if (!waitsForWifi()) return;
  pausedForWifi.add(id);
  void pauseDownload(id).catch((error) => console.warn("Failed to hold a download for Wi-Fi", error));
  useUiStore.getState().showToast({ variant: "info", message: getString("ios_download_waits_for_wifi", request.title) });
}

function followNetwork() {
  if (waitsForWifi()) {
    for (const item of Object.values(useDownloadStore.getState().active)) {
      if (item.status !== "downloading" && item.status !== "queued") continue;
      pausedForWifi.add(item.id);
      void pauseDownload(item.id).catch(() => pausedForWifi.delete(item.id));
    }
    return;
  }
  if (isOn(SETTINGS.DOWNLOAD_WIFI_ONLY, false) && !isOnWifi()) return;
  for (const id of pausedForWifi) void resumeDownload(id).catch((error) => console.warn("Failed to carry on a download", error));
  pausedForWifi.clear();
}

/** Holds and releases downloads as the connection or the setting changes, until the returned function is called. */
export function watchDownloadNetwork(): () => void {
  const stopNetwork = onNetworkChange(followNetwork);
  const stopSettings = useAppSettingsStore.subscribe((state, previous) => {
    if (state.values[SETTINGS.DOWNLOAD_WIFI_ONLY] !== previous.values[SETTINGS.DOWNLOAD_WIFI_ONLY]) followNetwork();
  });
  return () => {
    stopNetwork();
    stopSettings();
  };
}

/** With "Ask every time" off, starts the download in the default quality and says so; false when the dialog should open. */
export function downloadWithoutAsking(target: { video: VideoSummary } | { track: SongItem }): boolean {
  if (isOn(SETTINGS.DOWNLOAD_ASK_EVERY_TIME, true)) return false;
  const { values } = useAppSettingsStore.getState();
  const { showToast } = useUiStore.getState();
  const started = "video" in target ? startVideoDownload(target.video, values) : startMusicDownload(target.track, values);
  void started.then(
    () => showToast({ variant: "success", message: getString("auto_download_queued") }),
    (error) => {
      console.warn("Failed to start a download", error);
      showToast({ variant: "error", message: getString("ios_download_failed") });
    },
  );
  return true;
}

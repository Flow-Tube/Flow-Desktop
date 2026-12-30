import { create } from "zustand";
import { SETTINGS } from "./settings/schema";
import { usePreference } from "./usePreference";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

/**
 * How Flow opens a video that has already been downloaded on this device:
 * - `"offline"` (default): play the local downloaded copy without using the network.
 * - `"stream"`: stream online from YouTube (falling back to the downloaded copy if offline).
 */
export type DownloadedVideoPlaybackMode = "offline" | "stream";

/** What source the active video player actually loaded for `videoId`. */
export type ActivePlaybackSource = "offline" | "offline-fallback" | "stream";

export function normalizeDownloadedVideoPlaybackMode(
  raw: string | null | undefined,
): DownloadedVideoPlaybackMode {
  return raw === "stream" ? "stream" : "offline";
}

export function readDownloadedVideoPlaybackMode(): DownloadedVideoPlaybackMode {
  return normalizeDownloadedVideoPlaybackMode(
    useAppSettingsStore.getState().values[SETTINGS.DOWNLOADED_VIDEO_PLAYBACK],
  );
}

/** Order of playback sources to attempt for a video. */
export function playbackSourceOrder(
  hasDownload: boolean,
  mode: DownloadedVideoPlaybackMode,
): readonly ("offline" | "stream")[] {
  if (!hasDownload) return ["stream"];
  return mode === "stream" ? ["stream", "offline"] : ["offline", "stream"];
}

export function useDownloadedVideoPlaybackMode(): [
  DownloadedVideoPlaybackMode,
  (next: DownloadedVideoPlaybackMode) => void,
] {
  const [raw, setRaw] = usePreference(SETTINGS.DOWNLOADED_VIDEO_PLAYBACK, "offline");
  return [normalizeDownloadedVideoPlaybackMode(raw), (next) => setRaw(next)];
}

interface PlaybackSourceState {
  videoId: string | null;
  source: ActivePlaybackSource | null;
  setSource: (videoId: string | null, source: ActivePlaybackSource | null) => void;
}

export const usePlaybackSourceStore = create<PlaybackSourceState>((set) => ({
  videoId: null,
  source: null,
  setSource: (videoId, source) => set({ videoId, source }),
}));

export function setActiveVideoPlaybackSource(
  videoId: string | null,
  source: ActivePlaybackSource | null,
): void {
  usePlaybackSourceStore.getState().setSource(videoId, source);
}

export function useActiveVideoPlaybackSource(
  videoId: string | null | undefined,
): ActivePlaybackSource | null {
  return usePlaybackSourceStore((state) =>
    videoId && state.videoId === videoId ? state.source : null,
  );
}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { useDownloadStore } from "../store/useDownloadStore";
import { useUiStore } from "../store/useUiStore";
import type { VideoSummary } from "../types/video";

const networkState = vi.hoisted(() => ({
  kind: "wifi" as "none" | "wifi" | "cellular",
  listeners: new Set<() => void>(),
  setKind(next: "none" | "wifi" | "cellular") {
    this.kind = next;
    for (const listener of this.listeners) listener();
  },
}));

const pauseDownloadMock = vi.fn();
const resumeDownloadMock = vi.fn();
const startVideoDownloadMock = vi.fn();
const startMusicDownloadMock = vi.fn();

vi.mock("./nativeNetwork", () => ({
  isOnMobileData: () => networkState.kind === "cellular",
  isOnWifi: () => networkState.kind === "wifi",
  onNetworkChange: (listener: () => void) => {
    networkState.listeners.add(listener);
    return () => networkState.listeners.delete(listener);
  },
}));

vi.mock("./api/downloads", () => ({
  pauseDownload: (...args: unknown[]) => pauseDownloadMock(...args),
  resumeDownload: (...args: unknown[]) => resumeDownloadMock(...args),
}));

vi.mock("./downloadActions", () => ({
  startVideoDownload: (...args: unknown[]) => startVideoDownloadMock(...args),
  startMusicDownload: (...args: unknown[]) => startMusicDownloadMock(...args),
}));

vi.mock("./i18n/index", () => ({
  getString: (key: string, arg?: string) => (arg ? `${key}:${arg}` : key),
}));

const { downloadWithoutAsking, noteDownloadStarted, watchDownloadNetwork } = await import("./downloadPolicy");

const SAMPLE_VIDEO: VideoSummary = {
  id: "v1234567890",
  title: "Test Video",
  channelName: "Creator",
  channelId: "UC1",
  thumbnailUrl: null,
  durationSeconds: 60,
  viewCount: 10,
  publishedText: "Today",
};

describe("downloadPolicy", () => {
  let stopWatching: (() => void) | null = null;
  let showToastSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    pauseDownloadMock.mockReset().mockResolvedValue(undefined);
    resumeDownloadMock.mockReset().mockResolvedValue(undefined);
    startVideoDownloadMock.mockReset();
    startMusicDownloadMock.mockReset();
    networkState.kind = "wifi";
    networkState.listeners.clear();
    showToastSpy = vi.fn();
    useUiStore.setState({ showToast: showToastSpy as unknown as ReturnType<typeof useUiStore.getState>["showToast"] });
    useAppSettingsStore.setState({
      values: {
        [SETTINGS.DOWNLOAD_WIFI_ONLY]: "false",
        [SETTINGS.DOWNLOAD_ASK_EVERY_TIME]: "true",
      },
    });
    useDownloadStore.setState({ active: {} });
  });

  afterEach(() => {
    stopWatching?.();
    stopWatching = null;
    // Drain any module-scoped pausedForWifi set so tests stay isolated.
    useAppSettingsStore.setState({ values: { [SETTINGS.DOWNLOAD_WIFI_ONLY]: "false" } });
    networkState.setKind("wifi");
  });

  it("pauses a newly started download on cellular when Wi-Fi only is enabled and resumes on Wi-Fi", () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.DOWNLOAD_WIFI_ONLY]: "true" } });
    networkState.kind = "cellular";
    stopWatching = watchDownloadNetwork();

    noteDownloadStarted("job-1", {
      videoId: "v1",
      title: "Offline Clip",
      mediaKind: "video",
      qualityLabel: "1080p",
      parallel: true,
      threads: 3,
    });

    expect(pauseDownloadMock).toHaveBeenCalledWith("job-1");
    expect(showToastSpy).toHaveBeenCalledWith({
      variant: "info",
      message: "ios_download_waits_for_wifi:Offline Clip",
    });

    // Going offline (kind="none") must NOT resume Wi-Fi-only downloads or clear the paused set.
    networkState.setKind("none");
    expect(resumeDownloadMock).not.toHaveBeenCalled();

    // Returning to Wi-Fi resumes the held download once.
    networkState.setKind("wifi");
    expect(resumeDownloadMock).toHaveBeenCalledTimes(1);
    expect(resumeDownloadMock).toHaveBeenCalledWith("job-1");
  });

  it("pauses active downloading/queued items on cellular switch and resumes them if Wi-Fi only is turned off", () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.DOWNLOAD_WIFI_ONLY]: "true" } });
    useDownloadStore.setState({
      active: {
        "dl-active": { id: "dl-active", status: "downloading" } as never,
        "dl-queued": { id: "dl-queued", status: "queued" } as never,
        "dl-paused": { id: "dl-paused", status: "paused" } as never,
      },
    });
    stopWatching = watchDownloadNetwork();

    networkState.setKind("cellular");
    expect(pauseDownloadMock).toHaveBeenCalledTimes(2);
    expect(pauseDownloadMock).toHaveBeenCalledWith("dl-active");
    expect(pauseDownloadMock).toHaveBeenCalledWith("dl-queued");

    // Still offline -> still held.
    networkState.setKind("none");
    expect(resumeDownloadMock).not.toHaveBeenCalled();

    // Turning off Wi-Fi-only releases paused downloads immediately.
    useAppSettingsStore.setState({ values: { [SETTINGS.DOWNLOAD_WIFI_ONLY]: "false" } });
    expect(resumeDownloadMock).toHaveBeenCalledTimes(2);
    expect(resumeDownloadMock).toHaveBeenCalledWith("dl-active");
    expect(resumeDownloadMock).toHaveBeenCalledWith("dl-queued");
  });

  it("respects DOWNLOAD_ASK_EVERY_TIME and reports success or failure toasts in downloadWithoutAsking", async () => {
    // Default (true): dialog should open, returns false.
    expect(downloadWithoutAsking({ video: SAMPLE_VIDEO })).toBe(false);
    expect(startVideoDownloadMock).not.toHaveBeenCalled();

    useAppSettingsStore.setState({
      values: { [SETTINGS.DOWNLOAD_ASK_EVERY_TIME]: "false" },
    });
    startVideoDownloadMock.mockResolvedValueOnce({ id: "ok-1" });
    expect(downloadWithoutAsking({ video: SAMPLE_VIDEO })).toBe(true);
    await vi.waitFor(() =>
      expect(showToastSpy).toHaveBeenCalledWith({
        variant: "success",
        message: "auto_download_queued",
      }),
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    startVideoDownloadMock.mockRejectedValueOnce(new Error("network down"));
    expect(downloadWithoutAsking({ video: SAMPLE_VIDEO })).toBe(true);
    await vi.waitFor(() =>
      expect(showToastSpy).toHaveBeenCalledWith({
        variant: "error",
        message: "ios_download_failed",
      }),
    );
    warnSpy.mockRestore();
  });
});

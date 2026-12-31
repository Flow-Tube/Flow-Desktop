// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseFlowUrl } from "./flowHandoff";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import type { StreamInfo } from "../types/video";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const makeHlsShortInfo = (): StreamInfo => ({
  streamId: "short-hls",
  localUrl: "http://127.0.0.1:9/stream/main",
  hlsManifestUrl: "http://127.0.0.1:9/hls/master.m3u8",
  expiresAt: "",
  variants: [{
    id: "v-720", localUrl: "http://127.0.0.1:9/stream/v720", qualityLabel: "720p",
    mimeType: 'video/mp4; codecs="avc1.4d401f"', width: 720, height: 1280, fps: 30,
    bitrate: 1_500_000, isDefault: true, isPlayable: true, hasAudio: false, isVideoOnly: true, deliveryMethod: "progressive",
  }],
  captions: [],
  audioTracks: [{
    id: "a-en", label: "English (US)", languageCode: "en-US", localUrl: "http://127.0.0.1:9/stream/a",
    mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128_000, isDefault: true, available: true,
  }],
  dashManifestUrl: null,
});

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("probably");
  useAppSettingsStore.setState({ values: {} });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("./api/youtube");
  vi.doUnmock("./nativeHls");
  vi.resetModules();
  useAppSettingsStore.setState({ values: {} });
});

describe("iOS Shorts HLS selection & retry refresh (#255)", () => {
  it("prefers hlsManifestUrl on iOS so native AVPlayer takes over without parsing raw fMP4", async () => {
    vi.resetModules();
    vi.doMock("./nativeHls", () => ({ PREFERS_HLS: true }));
    const { selectShortPlaybackSource } = await import("./useShortStream");
    expect(selectShortPlaybackSource(makeHlsShortInfo())).toEqual({
      dashUrl: null,
      videoUrl: "http://127.0.0.1:9/hls/master.m3u8",
      audioUrl: null,
    });
  });

  it("forces backend refresh when retrying a failed Short stream", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(makeHlsShortInfo());
    vi.resetModules();
    vi.doMock("./api/youtube", () => ({ getStreamInfo }));
    const { useShortStream } = await import("./useShortStream");

    const root = createRoot(document.createElement("div"));
    function Harness({ retryToken }: { retryToken: number }) {
      useShortStream("short-retry1", true, retryToken);
      return null;
    }

    await act(async () => root.render(createElement(Harness, { retryToken: 0 })));
    await act(async () => root.render(createElement(Harness, { retryToken: 1 })));
    expect(getStreamInfo).toHaveBeenNthCalledWith(1, "short-retry1", { background: false, plainLinks: true });
    expect(getStreamInfo).toHaveBeenNthCalledWith(2, "short-retry1", { refresh: true, plainLinks: true });
    await act(async () => root.unmount());
  });
});

describe("Short deep links (#255)", () => {
  it("parses flow://shorts?v=ID and flow://shorts/ID and respects disabled Shorts player", () => {
    const id = "dQw4w9WgXcQ";
    expect(parseFlowUrl(`flow://shorts?v=${id}`)).toEqual({ action: "page", route: `/shorts/${id}` });
    expect(parseFlowUrl(`flow://shorts/${id}`)).toEqual({ action: "page", route: `/shorts/${id}` });
    expect(parseFlowUrl("flow://shorts/bad")).toBeNull();
    useAppSettingsStore.setState({ values: { [SETTINGS.SHORTS_CONTENT_ENABLED]: "false" } });
    expect(parseFlowUrl(`flow://shorts?v=${id}`)).toEqual({ action: "page", route: `/watch/${id}` });
  });
});

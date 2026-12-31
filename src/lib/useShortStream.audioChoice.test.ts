import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { StreamInfo } from "../types/video";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeMultiAudioShortInfo(tracks: StreamInfo["audioTracks"]): StreamInfo {
  return {
    streamId: "short-stream",
    localUrl: "http://127.0.0.1:9/stream/main",
    hlsManifestUrl: "http://127.0.0.1:9/hls/master.m3u8",
    expiresAt: "",
    variants: [
      {
        id: "v-720",
        localUrl: "http://127.0.0.1:9/stream/v720",
        qualityLabel: "720p",
        mimeType: 'video/mp4; codecs="avc1.4d401f"',
        width: 720,
        height: 1280,
        fps: 30,
        bitrate: 1_500_000,
        isDefault: true,
        isPlayable: true,
        hasAudio: false,
        isVideoOnly: true,
        deliveryMethod: "progressive",
      },
    ],
    captions: [],
    audioTracks: tracks,
    dashManifestUrl: null,
  };
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("probably");
  useAppSettingsStore.setState((state) => ({
    values: { ...state.values, [SETTINGS.PREFERRED_AUDIO_LANGUAGE]: "original" },
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("./api/youtube");
  vi.resetModules();
});

describe("useShortStream native audio track selection (#248)", () => {
  it("hands the Short's default German track to nativeAudioChoice on initial load", async () => {
    const getStreamInfo = vi.fn().mockResolvedValue(
      makeMultiAudioShortInfo([
        {
          id: "de-orig",
          label: "German (DE) original",
          languageCode: "de-DE",
          localUrl: "http://127.0.0.1:9/audio/de",
          mimeType: 'audio/mp4; codecs="mp4a.40.2"',
          bitrate: 128_000,
          isDefault: true,
          available: true,
        },
        {
          id: "en-dub",
          label: "English (US)",
          languageCode: "en-US",
          localUrl: "http://127.0.0.1:9/audio/en",
          mimeType: 'audio/mp4; codecs="mp4a.40.2"',
          bitrate: 128_000,
          isDefault: false,
          available: true,
        },
      ]),
    );
    vi.resetModules();
    vi.doMock("./api/youtube", () => ({ getStreamInfo }));
    const { useShortStream } = await import("./useShortStream");
    const { nativeAudioChoice } = await import("./nativeAudio");

    let latest: ReturnType<typeof useShortStream> | null = null;
    function Harness() {
      latest = useShortStream("short-de-orig", true, 0);
      return null;
    }

    const container = document.createElement("div");
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(Harness));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(latest!.audioTracks).toHaveLength(2);
    expect(nativeAudioChoice("short-de-orig")).toEqual({
      videoId: "short-de-orig",
      languageCode: "de-DE",
      label: "German (DE) original",
    });

    await act(async () => {
      root.unmount();
    });
  });

  it("applies preferred_audio_language on initial load and isolates preloaded Shorts", async () => {
    const getStreamInfo = vi.fn().mockImplementation((id: string) => {
      if (id === "short-active") {
        return Promise.resolve(
          makeMultiAudioShortInfo([
            {
              id: "en-orig",
              label: "English (US) original",
              languageCode: "en-US",
              localUrl: "http://127.0.0.1:9/audio/en",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 128_000,
              isDefault: true,
              available: true,
            },
            {
              id: "de-dub",
              label: "German (DE)",
              languageCode: "de-DE",
              localUrl: "http://127.0.0.1:9/audio/de",
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              bitrate: 128_000,
              isDefault: false,
              available: true,
            },
          ]),
        );
      }
      return Promise.resolve(
        makeMultiAudioShortInfo([
          {
            id: "fr-orig",
            label: "French (FR) original",
            languageCode: "fr-FR",
            localUrl: "http://127.0.0.1:9/audio/fr",
            mimeType: 'audio/mp4; codecs="mp4a.40.2"',
            bitrate: 128_000,
            isDefault: true,
            available: true,
          },
          {
            id: "en-dub2",
            label: "English (US)",
            languageCode: "en-US",
            localUrl: "http://127.0.0.1:9/audio/en2",
            mimeType: 'audio/mp4; codecs="mp4a.40.2"',
            bitrate: 128_000,
            isDefault: false,
            available: true,
          },
        ]),
      );
    });

    vi.resetModules();
    vi.doMock("./api/youtube", () => ({ getStreamInfo }));
    const { useAppSettingsStore: freshSettingsStore } = await import("../store/useAppSettingsStore");
    freshSettingsStore.setState((state) => ({
      values: { ...state.values, [SETTINGS.PREFERRED_AUDIO_LANGUAGE]: "de" },
    }));
    const { useShortStream } = await import("./useShortStream");
    const { nativeAudioChoice } = await import("./nativeAudio");

    let activeResult: ReturnType<typeof useShortStream> | null = null;
    function Harness() {
      activeResult = useShortStream("short-active", true, 0);
      useShortStream("short-preloaded", true, 0);
      return null;
    }

    const container = document.createElement("div");
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(Harness));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(activeResult!.selectedAudioTrackId).toBe("de-dub");
    expect(nativeAudioChoice("short-active")).toEqual({
      videoId: "short-active",
      languageCode: "de-DE",
      label: "German (DE)",
    });
    expect(nativeAudioChoice("short-preloaded")).toEqual({
      videoId: "short-preloaded",
      languageCode: "fr-FR",
      label: "French (FR) original",
    });

    await act(async () => {
      root.unmount();
    });
  });
});

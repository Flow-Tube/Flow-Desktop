import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { computeAvailableSourceModes } from "./useVideoStream";
import type { StreamInfo } from "../types/video";

const info = (extra: Partial<StreamInfo> = {}): StreamInfo =>
  ({
    streamId: "s",
    localUrl: "video",
    expiresAt: "",
    captions: [],
    dashManifestUrl: "manifest",
    hlsManifestUrl: "hls",
    variants: [{ id: "v", localUrl: "video", mimeType: 'video/mp4; codecs="avc1.640028"', qualityLabel: "1080p", isPlayable: true, isDefault: true, hasAudio: false, isVideoOnly: true, deliveryMethod: "progressive" }],
    audioTracks: [{ id: "a", label: "Original", localUrl: "audio", mimeType: 'audio/mp4; codecs="mp4a.40.2"', isDefault: true, available: true }],
    ...extra,
  }) as StreamInfo;

beforeEach(() => {
  vi.stubGlobal("MediaSource", { isTypeSupported: () => true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("computeAvailableSourceModes", () => {
  it("tries DASH, then the direct files, then HLS elsewhere", () => {
    expect(computeAvailableSourceModes(info(), false)).toEqual(["dash-native", "direct", "hls"]);
  });

  it("tries HLS before the direct files on Linux (#935)", () => {
    expect(computeAvailableSourceModes(info(), true)).toEqual(["dash-native", "hls", "direct"]);
  });

  it("keeps the direct files on Linux when there is no HLS", () => {
    expect(computeAvailableSourceModes(info({ hlsManifestUrl: null }), true)).toEqual(["dash-native", "direct"]);
  });

  it("puts HLS first for a live stream on every platform", () => {
    expect(computeAvailableSourceModes(info({ isLive: true }), false)).toEqual(["hls", "dash-native"]);
    expect(computeAvailableSourceModes(info({ isLive: true }), true)).toEqual(["hls", "dash-native"]);
  });

  it("plays a SABR session through its manifest only", () => {
    const session = info({
      dashManifestUrl: null,
      hlsManifestUrl: null,
      sabr: { available: true, manifestUrl: "manifest", requiresPoToken: false },
    });
    expect(computeAvailableSourceModes(session, false)).toEqual(["sabr-dash"]);
    const unavailable = { ...session, sabr: { available: false, requiresPoToken: true } };
    expect(computeAvailableSourceModes(unavailable, false)).toEqual(["direct"]);
  });
});

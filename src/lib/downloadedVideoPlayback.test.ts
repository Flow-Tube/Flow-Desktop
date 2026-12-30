import { describe, expect, it } from "vitest";
import {
  normalizeDownloadedVideoPlaybackMode,
  playbackSourceOrder,
  setActiveVideoPlaybackSource,
  usePlaybackSourceStore,
} from "./downloadedVideoPlayback";

describe("downloadedVideoPlayback", () => {
  it("defaults to offline when unset or unrecognized", () => {
    expect(normalizeDownloadedVideoPlaybackMode(undefined)).toBe("offline");
    expect(normalizeDownloadedVideoPlaybackMode(null)).toBe("offline");
    expect(normalizeDownloadedVideoPlaybackMode("")).toBe("offline");
    expect(normalizeDownloadedVideoPlaybackMode("offline")).toBe("offline");
    expect(normalizeDownloadedVideoPlaybackMode("stream")).toBe("stream");
  });

  it("orders offline first by default and stream-with-offline-fallback when streaming is preferred", () => {
    expect(playbackSourceOrder(false, "offline")).toEqual(["stream"]);
    expect(playbackSourceOrder(false, "stream")).toEqual(["stream"]);
    expect(playbackSourceOrder(true, "offline")).toEqual(["offline", "stream"]);
    expect(playbackSourceOrder(true, "stream")).toEqual(["stream", "offline"]);
  });

  it("tracks the active playback source per videoId", () => {
    setActiveVideoPlaybackSource("vid-1", "offline");
    expect(usePlaybackSourceStore.getState()).toMatchObject({ videoId: "vid-1", source: "offline" });
    setActiveVideoPlaybackSource("vid-1", "offline-fallback");
    expect(usePlaybackSourceStore.getState()).toMatchObject({ videoId: "vid-1", source: "offline-fallback" });
    setActiveVideoPlaybackSource("vid-2", "stream");
    expect(usePlaybackSourceStore.getState()).toMatchObject({ videoId: "vid-2", source: "stream" });
  });
});

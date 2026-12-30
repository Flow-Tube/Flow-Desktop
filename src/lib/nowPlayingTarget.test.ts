import { describe, expect, it } from "vitest";
import { resolveNowPlayingTarget, type NowPlayingSnapshot } from "./nowPlayingTarget";

const idle: NowPlayingSnapshot = {
  audioOnly: { videoId: null, isPlaying: false },
  music: { trackId: null, isPlaying: false },
  short: { id: null, isPlaying: false },
  video: { id: null, isPlaying: false },
};

describe("resolveNowPlayingTarget", () => {
  it("returns null when nothing is active", () => {
    expect(resolveNowPlayingTarget(idle)).toBeNull();
  });

  it("opens full music player when music is playing even if a video is paused", () => {
    expect(
      resolveNowPlayingTarget({
        ...idle,
        music: { trackId: "song1", isPlaying: true },
        video: { id: "vid1", isPlaying: false },
      }),
    ).toEqual({ kind: "music" });
  });

  it("opens the Audio-Only player when an audio-only video is playing", () => {
    expect(
      resolveNowPlayingTarget({
        ...idle,
        audioOnly: { videoId: "vid1", isPlaying: true },
        music: { trackId: "song1", isPlaying: false },
      }),
    ).toEqual({ kind: "audio-only" });
  });

  it("opens the Watch page when a regular video is playing", () => {
    expect(
      resolveNowPlayingTarget({
        ...idle,
        video: { id: "vid1", isPlaying: true },
      }),
    ).toEqual({ kind: "video", id: "vid1" });
  });

  it("opens the active Short when a Short is playing", () => {
    expect(
      resolveNowPlayingTarget({
        ...idle,
        short: { id: "short1", isPlaying: true },
      }),
    ).toEqual({ kind: "short", id: "short1" });
  });

  it("falls back to a paused audio-only, music, or video session when nothing is playing", () => {
    expect(resolveNowPlayingTarget({ ...idle, music: { trackId: "song1", isPlaying: false } })).toEqual({ kind: "music" });
    expect(resolveNowPlayingTarget({ ...idle, audioOnly: { videoId: "vid1", isPlaying: false } })).toEqual({ kind: "audio-only" });
    expect(resolveNowPlayingTarget({ ...idle, video: { id: "vid1", isPlaying: false } })).toEqual({ kind: "video", id: "vid1" });
  });
});

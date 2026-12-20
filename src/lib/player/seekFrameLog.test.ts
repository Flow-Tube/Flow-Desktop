import { act, createElement, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { framesBetween, readFrameCounts, SEEK_FRAMES_SETTLE_MS, useSeekFrameLog } from "./seekFrameLog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Quality = { totalVideoFrames: number; droppedVideoFrames: number; corruptedVideoFrames: number };

function fakeVideo(quality: Quality, size = { width: 1920, height: 1080 }) {
  const video = document.createElement("video");
  let time = 0;
  Object.defineProperty(video, "videoWidth", { get: () => size.width });
  Object.defineProperty(video, "videoHeight", { get: () => size.height });
  Object.defineProperty(video, "currentTime", { get: () => time, set: (value: number) => { time = value; } });
  Object.defineProperty(video, "getVideoPlaybackQuality", { value: () => ({ ...quality }) });
  return { video, quality, size };
}

describe("framesBetween", () => {
  it("counts the frames between two readings", () => {
    expect(framesBetween({ total: 100, dropped: 2, corrupted: 0 }, { total: 130, dropped: 5, corrupted: 1 })).toEqual({
      total: 30,
      dropped: 3,
      corrupted: 1,
    });
  });

  it("counts from zero after the counters were reset or never read", () => {
    const after = { total: 12, dropped: 0, corrupted: 0 };
    expect(framesBetween({ total: 500, dropped: 9, corrupted: 0 }, after)).toEqual(after);
    expect(framesBetween(null, after)).toEqual(after);
  });

  it("has nothing to say without a reading after", () => {
    expect(framesBetween({ total: 1, dropped: 0, corrupted: 0 }, null)).toBeNull();
  });
});

describe("readFrameCounts", () => {
  it("is null where the video can't report its frames", () => {
    const video = document.createElement("video");
    Object.defineProperty(video, "getVideoPlaybackQuality", { value: undefined });
    expect(readFrameCounts(video)).toBeNull();
  });
});

describe("useSeekFrameLog", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  function mount(video: HTMLVideoElement, enabled: boolean) {
    const log = vi.fn();
    const videoRef: RefObject<HTMLVideoElement | null> = { current: video };
    const logRef = { current: log };
    function Harness() {
      useSeekFrameLog(videoRef, logRef, "video-1", enabled);
      return null;
    }
    act(() => root.render(createElement(Harness)));
    return log;
  }

  it("logs the decoded size when it changes", () => {
    const { video, size } = fakeVideo({ totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0 });
    const log = mount(video, true);
    size.width = 854;
    size.height = 480;
    video.dispatchEvent(new Event("resize"));
    expect(log).toHaveBeenCalledWith("video-size", { width: 854, height: 480 });
  });

  it("logs the frames the second after a seek decoded", () => {
    const { video, quality } = fakeVideo({ totalVideoFrames: 400, droppedVideoFrames: 1, corruptedVideoFrames: 0 });
    const log = mount(video, true);
    video.currentTime = 668;
    video.dispatchEvent(new Event("seeking"));
    video.dispatchEvent(new Event("seeked"));
    quality.totalVideoFrames = 430;
    quality.droppedVideoFrames = 4;
    vi.advanceTimersByTime(SEEK_FRAMES_SETTLE_MS - 1);
    expect(log).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(log).toHaveBeenCalledWith("seek-frames", {
      to: 668,
      decoded: 30,
      dropped: 3,
      corrupted: 0,
      width: 1920,
      height: 1080,
    });
  });

  it("logs only the last of seeks that follow each other quickly", () => {
    const { video } = fakeVideo({ totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0 });
    const log = mount(video, true);
    video.currentTime = 10;
    video.dispatchEvent(new Event("seeking"));
    video.dispatchEvent(new Event("seeked"));
    video.currentTime = 20;
    video.dispatchEvent(new Event("seeking"));
    video.dispatchEvent(new Event("seeked"));
    vi.advanceTimersByTime(SEEK_FRAMES_SETTLE_MS);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("seek-frames", expect.objectContaining({ to: 20 }));
  });

  it("logs nothing off Linux", () => {
    const { video } = fakeVideo({ totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0 });
    const log = mount(video, false);
    video.dispatchEvent(new Event("resize"));
    video.dispatchEvent(new Event("seeking"));
    video.dispatchEvent(new Event("seeked"));
    vi.advanceTimersByTime(SEEK_FRAMES_SETTLE_MS);
    expect(log).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useVideoEq = vi.fn();
vi.mock("dashjs", () => ({ MediaPlayer: vi.fn() }));
vi.mock("../../lib/audio/useVideoEq", () => ({ useVideoEq: (...args: unknown[]) => useVideoEq(...args) }));
vi.mock("../../lib/useSubtitleSettingsSync", () => ({ useSubtitleSettingsSync: vi.fn() }));

const { ShortVideoSurface } = await import("./ShortVideoSurface");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const props = {
  videoId: "s",
  dashUrl: null,
  videoUrl: "http://127.0.0.1/video",
  audioUrl: "http://127.0.0.1/audio",
  audioTracks: [],
  selectedAudioTrackId: null,
  onSelectAudioTrack: () => {},
  onDoubleClickLike: () => {},
  qualities: [],
  captions: [],
  selectedQualityId: "auto",
  onSelectQuality: () => {},
  active: true,
  muted: true,
  volume: 1,
  playbackMode: "loop",
  autoScrollSeconds: 10,
} satisfies ComponentProps<typeof ShortVideoSurface>;

let host: HTMLElement;
let root: Root;
let playing: Set<HTMLMediaElement>;
let readyState: { video: number; audio: number };

const render = (extra: Partial<ComponentProps<typeof ShortVideoSurface>>) =>
  act(async () => root.render(createElement(ShortVideoSurface, { ...props, ...extra })));
const video = () => host.querySelector("video")!;
const audio = () => host.querySelector("audio")!;

beforeEach(() => {
  playing = new Set();
  readyState = { video: HTMLMediaElement.HAVE_FUTURE_DATA, audio: HTMLMediaElement.HAVE_FUTURE_DATA };
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    playing.add(this);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    playing.delete(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (this: HTMLMediaElement) {
    return !playing.has(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockImplementation(function (this: HTMLMediaElement) {
    return this.tagName === "AUDIO" ? readyState.audio : readyState.video;
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
});

describe("a muted Short", () => {
  it("plays its picture without its separate sound, and takes the sound up at the picture's place", async () => {
    await render({});
    await act(async () => void video().dispatchEvent(new Event("canplay")));
    expect(playing.has(video())).toBe(true);
    expect(playing.has(audio())).toBe(false);

    video().currentTime = 6;
    await render({ muted: false });
    expect(playing.has(audio())).toBe(true);
    expect(audio().muted).toBe(false);
    expect(audio().currentTime).toBe(6);

    await render({ muted: true });
    expect(playing.has(audio())).toBe(false);
    expect(playing.has(video())).toBe(true);

    // The picture starting over must not bring the sound back.
    await act(async () => void video().dispatchEvent(new Event("canplay")));
    expect(playing.has(audio())).toBe(false);
  });

  it("mutes the picture's own sound, on the element and behind the equalizer", async () => {
    await render({ audioUrl: null, muted: false });
    expect(video().muted).toBe(false);
    expect(useVideoEq.mock.lastCall?.[3]).toBe(1);
    await render({ audioUrl: null, muted: true });
    expect(video().muted).toBe(true);
    expect(useVideoEq.mock.lastCall?.[3]).toBe(0);
  });

  it("holds separate sound until the picture is ready and pauses it while the picture buffers", async () => {
    vi.useFakeTimers();
    try {
      readyState = { video: HTMLMediaElement.HAVE_NOTHING, audio: HTMLMediaElement.HAVE_FUTURE_DATA };
      await render({ muted: false });
      await act(async () => void audio().dispatchEvent(new Event("canplay")));
      expect(playing.has(video())).toBe(false);
      expect(playing.has(audio())).toBe(false);

      readyState.video = HTMLMediaElement.HAVE_FUTURE_DATA;
      await act(async () => void video().dispatchEvent(new Event("canplay")));
      expect(playing.has(audio())).toBe(true);

      audio().currentTime = 0.05;
      await act(async () => void vi.advanceTimersByTime(40));
      expect(playing.has(video())).toBe(true);

      await act(async () => void video().dispatchEvent(new Event("waiting")));
      expect(playing.has(audio())).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

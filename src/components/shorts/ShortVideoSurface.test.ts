// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingKey } from "../../lib/settings/schema";

vi.mock("dashjs", () => ({ MediaPlayer: vi.fn() }));
vi.mock("../../lib/audio/useVideoEq", () => ({ useVideoEq: vi.fn() }));
vi.mock("../../lib/useSubtitleSettingsSync", () => ({ useSubtitleSettingsSync: vi.fn() }));

const { ShortVideoSurface } = await import("./ShortVideoSurface");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const props = {
  videoId: "s",
  dashUrl: null,
  videoUrl: "http://127.0.0.1/video",
  audioUrl: "http://127.0.0.1/english",
  audioTracks: [],
  selectedAudioTrackId: null,
  onSelectAudioTrack: () => {},
  onDoubleClickLike: () => {},
  qualities: [],
  captions: [],
  selectedQualityId: "auto",
  onSelectQuality: () => {},
  active: true,
  muted: false,
  volume: 1,
  playbackMode: "loop",
  autoScrollSeconds: 10,
} satisfies ComponentProps<typeof ShortVideoSurface>;

const { usePlayerStore } = await import("../../store/usePlayerStore");
const { useAppSettingsStore } = await import("../../store/useAppSettingsStore");
const { SETTINGS } = await import("../../lib/settings/schema");

let host: HTMLElement;
let root: Root;
let paused: WeakMap<HTMLMediaElement, boolean>;
/** What each element has loaded; everything unless a test says otherwise. */
let readyState: { video: number; audio: number };
let soundMoves: boolean;
const load = vi.fn();
const play = vi.fn();

const render = (extra: Partial<Record<"videoId" | "videoUrl" | "audioUrl", string>>) =>
  act(async () => root.render(createElement(ShortVideoSurface, { ...props, ...extra })));
const video = () => host.querySelector("video")!;
const audio = () => host.querySelector("audio")!;

beforeEach(() => {
  paused = new WeakMap();
  readyState = { video: 4, audio: 4 };
  soundMoves = true;
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockImplementation(function (this: HTMLMediaElement) {
    return this instanceof HTMLVideoElement ? readyState.video : readyState.audio;
  });
  load.mockReset();
  play.mockReset().mockImplementation(function (this: HTMLMediaElement) {
    paused.set(this, false);
    // The clock of a sound starts to move, or only by the trace WebKit reports at once.
    if (this instanceof HTMLAudioElement) this.currentTime += soundMoves ? 0.011 : 0.0002;
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(load);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    paused.set(this, true);
  });
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (this: HTMLMediaElement) {
    return paused.get(this) ?? true;
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
});

async function startPlayingAt(seconds: number) {
  await render({});
  await act(async () => void video().dispatchEvent(new Event("canplay")));
  video().currentTime = seconds;
  load.mockClear();
  play.mockClear();
}

/** The new files report their length, at the start as in a browser. */
async function loaded() {
  for (const element of [video(), audio()]) {
    element.currentTime = 0;
    await act(async () => void element.dispatchEvent(new Event("loadedmetadata")));
  }
}

describe("changing the audio language of a Short", () => {
  it("swaps only the audio and keeps the position", async () => {
    await startPlayingAt(7);
    await render({ audioUrl: "http://127.0.0.1/spanish" });
    expect(audio().getAttribute("src")).toBe("http://127.0.0.1/spanish");
    expect(video().getAttribute("src")).toBe(props.videoUrl);
    expect(video().currentTime).toBe(7);
    expect(audio().currentTime).toBeCloseTo(7, 1);
    expect(load.mock.contexts).not.toContain(video());
    expect(play.mock.contexts).toContain(audio());
  });

  it("keeps a pause", async () => {
    await startPlayingAt(7);
    await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" })));
    expect(video().paused).toBe(true);
    play.mockClear();
    await render({ audioUrl: "http://127.0.0.1/spanish" });
    expect(audio().currentTime).toBeCloseTo(7, 1);
    expect(play.mock.contexts).not.toContain(audio());
  });

  it("still loads both from the start when the video changes", async () => {
    await startPlayingAt(7);
    await render({ videoId: "t", videoUrl: "http://127.0.0.1/other", audioUrl: "http://127.0.0.1/spanish" });
    expect(video().getAttribute("src")).toBe("http://127.0.0.1/other");
    expect(audio().getAttribute("src")).toBe("http://127.0.0.1/spanish");
    expect(load.mock.contexts).toContain(video());
    await loaded();
    expect([video().currentTime, audio().currentTime]).toEqual([0, 0]);
  });
});

describe("changing the quality of a Short", () => {
  const other = { videoUrl: "http://127.0.0.1/480p" };

  it("carries on from the same place, sound included", async () => {
    await startPlayingAt(7);
    readyState = { video: 1, audio: 1 };
    await render(other);
    expect(video().getAttribute("src")).toBe(other.videoUrl);
    await loaded();
    readyState = { video: 4, audio: 4 };
    expect([video().currentTime, audio().currentTime]).toEqual([7, 7]);
    // Asked to play at once, or WebKit may never load up to there.
    expect(play.mock.contexts).toEqual([video()]);
    play.mockClear();
    await act(async () => void video().dispatchEvent(new Event("playing")));
    await act(async () => void video().dispatchEvent(new Event("pause")));
    expect(play.mock.contexts).toEqual([audio(), video()]);
  });

  it("waits for a picture that is still seeking to that place", async () => {
    await startPlayingAt(7);
    readyState = { video: 1, audio: 4 };
    await render(other);
    await loaded();
    const seeking = vi.spyOn(video(), "seeking", "get").mockReturnValue(true);
    readyState = { video: 4, audio: 4 };
    await act(async () => void video().dispatchEvent(new Event("playing")));
    expect(video().paused).toBe(false);
    seeking.mockReturnValue(false);
    play.mockClear();
    await act(async () => void video().dispatchEvent(new Event("seeked")));
    expect(video().paused).toBe(true);
    await act(async () => void video().dispatchEvent(new Event("pause")));
    expect(play.mock.contexts).toEqual([audio(), video()]);
  });

  it("waits for a sound that is still seeking to that place", async () => {
    await startPlayingAt(7);
    readyState = { video: 1, audio: 4 };
    await render(other);
    await loaded();
    const seeking = vi.spyOn(audio(), "seeking", "get").mockReturnValue(true);
    play.mockClear();
    readyState = { video: 4, audio: 4 };
    await act(async () => void video().dispatchEvent(new Event("playing")));
    await act(async () => void video().dispatchEvent(new Event("pause")));
    expect(play).not.toHaveBeenCalled();
    seeking.mockReturnValue(false);
    await act(async () => void audio().dispatchEvent(new Event("seeked")));
    expect(play.mock.contexts).toEqual([audio(), video()]);
  });

  it("keeps the place when the quality changes again before the first one has loaded", async () => {
    await startPlayingAt(7);
    await render(other);
    readyState = { video: 0, audio: 0 };
    await render({ videoUrl: "http://127.0.0.1/360p" });
    await loaded();
    expect(video().currentTime).toBe(7);
  });

  it("keeps a pause", async () => {
    await startPlayingAt(7);
    await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" })));
    play.mockClear();
    await render(other);
    await loaded();
    await act(async () => void video().dispatchEvent(new Event("canplay")));
    expect(video().currentTime).toBe(7);
    expect(play).not.toHaveBeenCalled();
  });

  it("plays a paused picture that is not ready yet, and lets the sound in once it moves", async () => {
    await startPlayingAt(7);
    const pressK = () => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" })));
    await pressK();
    await render(other);
    await loaded();
    play.mockClear();
    readyState = { video: 1, audio: 4 };
    await pressK();
    expect(play.mock.contexts).toEqual([video()]);
    readyState = { video: 4, audio: 4 };
    play.mockClear();
    await act(async () => void video().dispatchEvent(new Event("playing")));
    await act(async () => void video().dispatchEvent(new Event("pause")));
    expect(play.mock.contexts).toEqual([audio(), video()]);
  });
});

describe("starting a Short", () => {
  const ready = async (element: HTMLMediaElement) => {
    readyState[element instanceof HTMLVideoElement ? "video" : "audio"] = 4;
    await act(async () => void element.dispatchEvent(new Event("canplay")));
  };
  beforeEach(() => {
    readyState = { video: 0, audio: 0 };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds the sound until the picture is ready", async () => {
    await render({});
    await ready(audio());
    expect(play).not.toHaveBeenCalled();
    await ready(video());
    expect(play.mock.contexts).toEqual([audio(), video()]);
    expect(audio().currentTime).toBeCloseTo(0, 1);
  });

  it("holds the picture until the sound is ready", async () => {
    await render({});
    await ready(video());
    expect(play).not.toHaveBeenCalled();
    await ready(audio());
    expect(play.mock.contexts).toEqual([audio(), video()]);
  });

  it("shows the first frame until the sound gets going, for 0.6 s at most", async () => {
    vi.useFakeTimers();
    soundMoves = false;
    await render({});
    await ready(audio());
    await ready(video());
    await act(async () => void vi.advanceTimersByTime(300));
    expect(play.mock.contexts).toEqual([audio()]);
    audio().currentTime = 0.02;
    await act(async () => void vi.advanceTimersByTime(20));
    expect(play.mock.contexts).toEqual([audio(), video()]);

    play.mockClear();
    await render({ videoUrl: "http://127.0.0.1/other", audioUrl: "http://127.0.0.1/other-audio" });
    await ready(video());
    await act(async () => void vi.advanceTimersByTime(580));
    expect(play.mock.contexts).not.toContain(video());
    await act(async () => void vi.advanceTimersByTime(40));
    expect(play.mock.contexts).toContain(video());
  });

  it("does not wait for the sound of a muted Short", async () => {
    await act(async () => root.render(createElement(ShortVideoSurface, { ...props, muted: true })));
    await ready(video());
    expect(play.mock.contexts).toEqual([video()]);
  });

  it("starts the picture alone when the sound takes too long, and lets the sound join where it is", async () => {
    vi.useFakeTimers();
    await render({});
    await ready(video());
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(play.mock.contexts).toEqual([video()]);
    video().currentTime = 3;
    await ready(audio());
    expect(audio().currentTime).toBeCloseTo(3, 1);
    expect(audio().paused).toBe(false);
  });

  it("starts the picture when the sound cannot be loaded", async () => {
    await render({});
    await ready(video());
    Object.defineProperty(audio(), "error", { value: { code: 4 } });
    await act(async () => void audio().dispatchEvent(new Event("error")));
    expect(play.mock.contexts).toEqual([video()]);
  });

  it("holds the sound while the picture stalls instead of playing it again", async () => {
    await render({});
    await ready(audio());
    await ready(video());
    video().currentTime = 5;
    audio().currentTime = 5.05;
    readyState.video = 2;
    await act(async () => void video().dispatchEvent(new Event("waiting")));
    expect(audio().paused).toBe(true);
    readyState.video = 4;
    await act(async () => void video().dispatchEvent(new Event("playing")));
    expect(audio().paused).toBe(false);
    expect(audio().currentTime).toBeCloseTo(5.05, 1);
  });
});

const button = (label: string) =>
  [...host.querySelectorAll("button")].find(
    (element) => element.getAttribute("aria-label") === label || element.textContent?.includes(label),
  );

async function pickSpeed(label: string) {
  await act(async () => button("Short settings")?.click());
  await act(async () => button("Playback speed")?.click());
  await act(async () => button(label)?.click());
}

describe("the speed of a Short", () => {
  beforeEach(() => {
    // What a browser does on every load, and what jsdom leaves out.
    load.mockImplementation(function (this: HTMLMediaElement) {
      this.playbackRate = this.defaultPlaybackRate;
    });
    useAppSettingsStore.setState((state) => ({ values: { ...state.values, [SETTINGS.PLAYBACK_SPEED]: "2.0" } }));
  });
  afterEach(() => {
    useAppSettingsStore.setState(useAppSettingsStore.getInitialState());
    usePlayerStore.setState(usePlayerStore.getInitialState());
  });

  it("stays on the picture and the sound when the next Short loads at the same speed", async () => {
    await render({});
    expect([video().playbackRate, audio().playbackRate]).toEqual([2, 2]);
    await render({ videoUrl: "http://127.0.0.1/other", audioUrl: "http://127.0.0.1/other-audio" });
    expect([video().playbackRate, audio().playbackRate]).toEqual([2, 2]);
  });

  it("leaves the video player's speed alone, so a video in the mini player keeps its own", async () => {
    usePlayerStore.getState().setPlaybackRate(1.75);
    await render({});
    expect(video().playbackRate).toBe(2);
    await pickSpeed("1.5x");
    expect(video().playbackRate).toBe(1.5);
    expect(usePlayerStore.getState().playbackRate).toBe(1.75);
  });
});

describe("the Shorts speed setting (#1082)", () => {
  const setting = (key: SettingKey) => useAppSettingsStore.getState().values[key];
  const configure = (values: Record<string, string>) =>
    useAppSettingsStore.setState((state) => ({ values: { ...state.values, ...values } }));

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    configure({ [SETTINGS.PLAYBACK_SPEED]: "2.0", [SETTINGS.REMEMBER_PLAYBACK_SPEED]: "true" });
  });
  afterEach(() => {
    useAppSettingsStore.setState(useAppSettingsStore.getInitialState());
  });

  it("works as before with Same as videos: the video speed, saved with Remember speed", async () => {
    expect(setting(SETTINGS.SHORTS_PLAYBACK_SPEED)).toBe("same");
    await render({});
    expect(video().playbackRate).toBe(2);
    await pickSpeed("1.5x");
    expect(setting(SETTINGS.PLAYBACK_SPEED)).toBe("1.5");
    expect(setting(SETTINGS.SHORTS_PLAYBACK_SPEED)).toBe("same");
  });

  it("starts at the Shorts speed and saves a pick there, leaving the video speed alone", async () => {
    configure({ [SETTINGS.SHORTS_PLAYBACK_SPEED]: "1.25" });
    await render({});
    expect(video().playbackRate).toBe(1.25);
    await pickSpeed("1.5x");
    expect(video().playbackRate).toBe(1.5);
    expect(setting(SETTINGS.SHORTS_PLAYBACK_SPEED)).toBe("1.5");
    expect(setting(SETTINGS.PLAYBACK_SPEED)).toBe("2.0");
  });

  it("saves a pick to the Shorts speed even with Remember speed off", async () => {
    configure({ [SETTINGS.SHORTS_PLAYBACK_SPEED]: "1.25", [SETTINGS.REMEMBER_PLAYBACK_SPEED]: "false" });
    await render({});
    await pickSpeed("0.75x");
    expect(setting(SETTINGS.SHORTS_PLAYBACK_SPEED)).toBe("0.75");
  });

  it("never saves the hold-for-speed boost", async () => {
    vi.useFakeTimers();
    try {
      configure({ [SETTINGS.SHORTS_PLAYBACK_SPEED]: "1.25" });
      await render({});
      Element.prototype.setPointerCapture ??= () => {};
      const surface = host.querySelector<HTMLElement>(".inset-0.cursor-default")!;
      await act(async () => {
        surface.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
        vi.advanceTimersByTime(1000);
      });
      expect(video().playbackRate).toBe(2);
      await act(async () => {
        surface.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 }));
      });
      expect(video().playbackRate).toBe(1.25);
      expect(setting(SETTINGS.SHORTS_PLAYBACK_SPEED)).toBe("1.25");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a Short whose file reports twice its length, as WebKit does on macOS", () => {
  const qualities = [
    { id: "136", localUrl: props.videoUrl, qualityLabel: "720p", isVideoOnly: true, isPlayable: true, approxDurationMs: 40_000 },
  ] as ComponentProps<typeof ShortVideoSurface>["qualities"];
  const onRequestAdvance = vi.fn();
  const playTo = async (seconds: number, playbackMode: string) => {
    onRequestAdvance.mockReset();
    await act(async () =>
      root.render(createElement(ShortVideoSurface, { ...props, qualities, playbackMode, onRequestAdvance })),
    );
    vi.spyOn(video(), "duration", "get").mockReturnValue(80);
    await act(async () => void video().dispatchEvent(new Event("canplay")));
    video().currentTime = seconds;
    await act(async () => void video().dispatchEvent(new Event("timeupdate")));
  };

  it("loops at the real end", async () => {
    await playTo(39.9, "loop");
    expect(video().currentTime).toBe(39.9);
    await playTo(40.1, "loop");
    expect(video().currentTime).toBe(0);
    expect(audio().currentTime).toBeCloseTo(0, 1);
    expect(video().paused).toBe(false);
  });

  it("loops when the picture runs out just before the listed end, but not on a stall earlier on", async () => {
    await playTo(30, "loop");
    await act(async () => void video().dispatchEvent(new Event("waiting")));
    expect(video().currentTime).toBe(30);
    await playTo(39.87, "loop");
    await act(async () => void video().dispatchEvent(new Event("waiting")));
    expect(video().currentTime).toBe(0);
  });

  it("stops and asks for the next one at the real end without Loop, once", async () => {
    await playTo(40.1, "auto_next");
    expect(video().paused).toBe(true);
    await act(async () => void video().dispatchEvent(new Event("timeupdate")));
    expect(onRequestAdvance).toHaveBeenCalledTimes(1);
  });
});

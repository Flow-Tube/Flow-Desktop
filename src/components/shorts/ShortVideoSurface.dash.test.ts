// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioTrack, StreamVariant } from "../../types/video";

const platform = vi.hoisted(() => ({ linux: true, macos: false }));
const createPlayer = vi.hoisted(() => vi.fn());

vi.mock("dashjs", () => ({ MediaPlayer: { events: { STREAM_INITIALIZED: "ready", ERROR: "error" } } }));
vi.mock("../../lib/dashSetup", () => ({ createProxiedDashPlayer: createPlayer }));
vi.mock("../../lib/platform", async (original) => ({
  ...(await original<typeof import("../../lib/platform")>()),
  get IS_LINUX_RUNTIME() {
    return platform.linux;
  },
  get IS_MACOS_RUNTIME() {
    return platform.macos;
  },
}));
vi.mock("../../lib/audio/useVideoEq", () => ({ useVideoEq: vi.fn() }));
vi.mock("../../lib/useSubtitleSettingsSync", () => ({ useSubtitleSettingsSync: vi.fn() }));

const { ShortVideoSurface } = await import("./ShortVideoSurface");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DASH = "http://127.0.0.1/manifest";
const quality = (id: string, bitrate: number, codec = "avc1.4D401F") =>
  ({ id, bitrate, mimeType: `video/mp4; codecs="${codec}"`, localUrl: `http://127.0.0.1/${id}`, qualityLabel: id, isVideoOnly: true, isPlayable: true }) as StreamVariant;
const language = (id: string) => ({ id, label: id, localUrl: `http://127.0.0.1/${id}`, available: true }) as AudioTrack;
const tracks = {
  video: [
    { type: "video", id: "video-vp9", bitrateList: [{ id: "248" }] },
    { type: "video", id: "video-h264", bitrateList: [{ id: "136" }, { id: "137" }] },
  ],
  audio: [
    { type: "audio", id: "audio-en" },
    { type: "audio", id: "audio-es" },
  ],
};

/** The parts of dash.js a Short uses. */
function fakePlayer() {
  const handlers = new Map<string, () => void>();
  let selectInitial: (list: unknown[]) => unknown[] = (list) => list;
  let representation = "136";
  let audioTrack = tracks.audio[0];
  return {
    on: (event: string, handler: () => void) => handlers.set(event, handler),
    off: vi.fn(),
    // dash.js listens for the end of the video too, and pauses it.
    initialize: vi.fn((element: HTMLVideoElement) => element.addEventListener("ended", () => element.pause())),
    destroy: vi.fn(),
    updateSettings: vi.fn(),
    setCustomInitialTrackSelectionFunction: (select: typeof selectInitial) => {
      selectInitial = select;
    },
    getTracksFor: (type: "video" | "audio") => tracks[type],
    getCurrentRepresentationForType: () => ({ id: representation }),
    setRepresentationForTypeById: vi.fn((_type: string, id: string) => {
      representation = id;
    }),
    getCurrentTrackFor: () => audioTrack,
    setCurrentTrack: vi.fn((track: (typeof tracks.audio)[number]) => {
      audioTrack = track;
    }),
    fire: (event: string) => handlers.get(event)?.(),
    initial: (type: "video" | "audio") => selectInitial(tracks[type]),
  };
}

const props = {
  videoId: "s",
  dashUrl: DASH,
  videoUrl: "http://127.0.0.1/136",
  audioUrl: "http://127.0.0.1/en",
  audioTracks: [language("en"), language("es")],
  selectedAudioTrackId: null,
  onSelectAudioTrack: () => {},
  onDoubleClickLike: () => {},
  qualities: [quality("137", 4_000_000), quality("136", 1_500_400), quality("248", 2_000_000, "vp09.00.10.08")],
  captions: [],
  selectedQualityId: "auto",
  onSelectQuality: () => {},
  active: true,
  muted: false,
  volume: 1,
  playbackMode: "loop",
  autoScrollSeconds: 10,
} satisfies ComponentProps<typeof ShortVideoSurface>;

let host: HTMLElement;
let root: Root;
let player: ReturnType<typeof fakePlayer>;
const play = vi.fn(() => Promise.resolve());
const onError = vi.fn();

const render = (extra: Partial<ComponentProps<typeof ShortVideoSurface>> = {}) =>
  act(async () => root.render(createElement(ShortVideoSurface, { ...props, onError, ...extra })));
const video = () => host.querySelector("video")!;
const audio = () => host.querySelector("audio")!;

beforeEach(() => {
  platform.linux = true;
  platform.macos = false;
  player = fakePlayer();
  createPlayer.mockReset().mockImplementation(() => player);
  play.mockClear();
  onError.mockReset();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
});

describe("a Short on Linux", () => {
  it("plays both tracks from the manifest, at the quality and language the files would have", async () => {
    await render();
    expect(player.initialize).toHaveBeenCalledWith(video(), DASH, true, undefined);
    expect(audio().hasAttribute("src")).toBe(false);
    expect(createPlayer.mock.calls[0]![1].abr).toEqual({
      autoSwitchBitrate: { video: false, audio: false },
      initialBitrate: { video: 1501 },
    });
    expect(player.initial("video")).toEqual([tracks.video[1]]);
    expect(player.initial("audio")).toEqual([tracks.audio[0]]);
    await act(async () => player.fire("ready"));
    expect(play).toHaveBeenCalled();
    expect(player.setRepresentationForTypeById).not.toHaveBeenCalled();
  });

  it("changes quality and language without loading the Short again", async () => {
    await render();
    await act(async () => player.fire("ready"));
    await render({ videoUrl: "http://127.0.0.1/137" });
    expect(player.setRepresentationForTypeById).toHaveBeenCalledWith("video", "137", false);
    await render({ videoUrl: "http://127.0.0.1/137", audioUrl: "http://127.0.0.1/es" });
    expect(player.setCurrentTrack).toHaveBeenCalledWith(tracks.audio[1]);
    expect(createPlayer).toHaveBeenCalledTimes(1);
  });

  it("starts a new player at the same place for a quality in another codec", async () => {
    await render();
    await act(async () => player.fire("ready"));
    vi.spyOn(video(), "readyState", "get").mockReturnValue(4);
    video().currentTime = 4;
    const first = player;
    player = fakePlayer();
    await render({ videoUrl: "http://127.0.0.1/248" });
    expect(first.setRepresentationForTypeById).not.toHaveBeenCalled();
    expect(first.destroy).toHaveBeenCalled();
    expect(player.initialize).toHaveBeenCalledWith(video(), DASH, true, 4);
    expect(player.initial("video")).toEqual([tracks.video[0]]);
  });

  it("keeps a seek made while the player starts, and applies it at the first frame", async () => {
    await render();
    vi.spyOn(video(), "duration", "get").mockReturnValue(40);
    await act(async () => void video().dispatchEvent(new Event("durationchange")));
    const press = () => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "9" })));
    await press();
    expect(video().currentTime).toBe(0);
    await act(async () => void video().dispatchEvent(new Event("canplay")));
    expect(video().currentTime).toBe(36);
    video().currentTime = 1;
    await press();
    expect(video().currentTime).toBe(36);
  });

  it("falls back to the files where it stopped when the manifest fails", async () => {
    await render();
    vi.spyOn(video(), "readyState", "get").mockReturnValue(4);
    video().currentTime = 4;
    await act(async () => player.fire("error"));
    video().currentTime = 0;
    await act(async () => void video().dispatchEvent(new Event("loadedmetadata")));
    expect(player.destroy).toHaveBeenCalled();
    expect(video().getAttribute("src")).toBe(props.videoUrl);
    expect(audio().getAttribute("src")).toBe(props.audioUrl);
    expect(video().currentTime).toBe(4);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports an error when there are no files to fall back to", async () => {
    await render({ videoUrl: null, audioUrl: null });
    await act(async () => player.fire("error"));
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("starts over at the end with Loop, and asks for the next one without it", async () => {
    const onRequestAdvance = vi.fn();
    await render({ onRequestAdvance });
    video().currentTime = 20;
    play.mockClear();
    const pause = vi.mocked(HTMLMediaElement.prototype.pause);
    pause.mockClear();
    await act(async () => {
      video().dispatchEvent(new Event("ended"));
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(video().currentTime).toBe(0);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.invocationCallOrder[0]).toBeGreaterThan(Math.max(...pause.mock.invocationCallOrder));
    expect(onRequestAdvance).not.toHaveBeenCalled();
    await render({ onRequestAdvance, playbackMode: "auto_next" });
    await act(async () => void video().dispatchEvent(new Event("ended")));
    expect(onRequestAdvance).toHaveBeenCalledTimes(1);
  });
});

it("plays from the manifest on macOS too", async () => {
  Object.assign(platform, { linux: false, macos: true });
  await render();
  expect(player.initialize).toHaveBeenCalledWith(video(), DASH, true, undefined);
  expect(audio().hasAttribute("src")).toBe(false);
});

it("keeps playing the files on Windows", async () => {
  platform.linux = false;
  await render();
  expect(createPlayer).not.toHaveBeenCalled();
  expect(video().getAttribute("src")).toBe(props.videoUrl);
  expect(audio().getAttribute("src")).toBe(props.audioUrl);
});

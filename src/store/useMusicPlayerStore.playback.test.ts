import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MusicStreamInfo, SongItem } from "../types/music";

const song = (id: string): SongItem => ({
  id,
  title: `Song ${id}`,
  artists: [],
  album: null,
  duration: 200,
  musicVideoType: "MUSIC_VIDEO_TYPE_ATV",
  thumbnail: "",
  explicit: false,
  videoId: id,
  playlistId: null,
  params: null,
});

const calls: string[] = [];
const { engine, resolveMusicStream, getMusicWatchQueue, lastMusicStreamSource, wasMusicLinkRefused, platformState } = vi.hoisted(() => ({
  platformState: { mobile: false },
  engine: {
    activatePreloaded: vi.fn(() => false),
    clearPreload: vi.fn(() => null),
    getActiveLoudness: vi.fn(() => -3),
    setLoudness: vi.fn(),
    load: vi.fn(async () => {}),
    seekWhenReady: vi.fn(),
    play: vi.fn(async () => {}),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getContextState: vi.fn(() => "running"),
    getBufferedEnd: vi.fn(() => 10),
    getErrorCode: vi.fn((): number | null => null),
    getErrorMessage: vi.fn((): string | null => null),
    wantsAac: vi.fn(() => false),
    getCurrentTime: vi.fn(() => 0),
    getSpeed: vi.fn(() => 1),
    armCrossfade: vi.fn(),
    holdForSkip: vi.fn(),
    replay: vi.fn(),
    setVolume: vi.fn(),
    setMuted: vi.fn(),
  },
  resolveMusicStream: vi.fn(),
  lastMusicStreamSource: vi.fn<(videoId: string) => { usedClient: string; itag: number; mimeType: string } | null>(() => null),
  getMusicWatchQueue: vi.fn(),
  wasMusicLinkRefused: vi.fn(async (_videoId: string) => false),
}));

vi.mock("../lib/platform", () => ({
  get IS_MOBILE_RUNTIME() {
    return platformState.mobile;
  },
  IS_MACOS_RUNTIME: false,
  IS_LINUX_RUNTIME: false,
  IS_WINDOWS_RUNTIME: false,
}));
vi.mock("../lib/audio/musicAudioEngine", () => ({ musicAudioEngine: engine }));
vi.mock("../lib/musicStreamResolution", () => ({
  resolveMusicStream,
  prefetchMusicStream: vi.fn(),
  invalidateMusicStream: vi.fn(),
  lastMusicStreamSource,
  isResolveTimeout: (error: { timedOut?: boolean }) => error?.timedOut === true,
}));
vi.mock("../lib/musicPreload", () => ({ preloadTrack: vi.fn() }));
vi.mock("../lib/useDownloads", () => ({ findDownloadedRecord: () => undefined }));
vi.mock("./useDownloadsLibraryStore", () => ({
  useDownloadsLibraryStore: { getState: () => ({ loaded: true, ensureLoaded: async () => {} }) },
}));
vi.mock("../lib/api/music", () => ({
  getMusicWatchQueue,
  wasMusicLinkRefused,
  getMusicQueueContinuation: vi.fn(),
  rankMusicCandidates: (items: SongItem[]) => Promise.resolve(items),
}));

import { useAppSettingsStore } from "./useAppSettingsStore";
import { useMusicPlayerStore } from "./useMusicPlayerStore";
import { preloadTrack } from "../lib/musicPreload";
import { SETTINGS } from "../lib/settings/schema";

const stream = (id: string) =>
  ({ videoId: id, audioUrl: `http://127.0.0.1/stream/${id}`, loudnessDb: -2 }) as MusicStreamInfo;

beforeEach(() => {
  calls.length = 0;
  engine.play.mockImplementation(async () => {
    calls.push("play");
  });
  getMusicWatchQueue.mockImplementation(async () => {
    calls.push("radio");
    return { items: [], continuation: null, radioPlaylistId: null };
  });
  resolveMusicStream.mockImplementation(async (id: string) => stream(id));
  useMusicPlayerStore.setState({ radioEnabled: true, isShuffle: false, repeatMode: "none" });
});

afterEach(() => {
  vi.clearAllMocks();
  engine.activatePreloaded.mockReturnValue(false);
});

describe("starting a track", () => {
  it("plays a preloaded track without looking it up again", async () => {
    engine.activatePreloaded.mockReturnValue(true);
    await useMusicPlayerStore.getState().playTrack(song("next"));

    expect(resolveMusicStream).not.toHaveBeenCalled();
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(useMusicPlayerStore.getState().loudnessDb).toBe(-3);
  });

  it("fetches the radio only once the track is playing", async () => {
    await useMusicPlayerStore.getState().playTrack(song("first"));
    await Promise.resolve();

    expect(calls[0]).toBe("play");
    expect(calls).toContain("radio");
  });

  it("starts a handed-over queue at its position in one load, paused when asked", async () => {
    await useMusicPlayerStore.getState().playQueue([song("a"), song("b")], 1, null, { at: 42, autoplay: false });

    expect(resolveMusicStream).toHaveBeenCalledTimes(1);
    expect(engine.seekWhenReady).toHaveBeenCalledWith(42);
    expect(engine.play).not.toHaveBeenCalled();
    expect(useMusicPlayerStore.getState()).toMatchObject({ isPlaying: false, progress: 42 });
  });

  it("retries a failed lookup once before showing an error", async () => {
    resolveMusicStream.mockRejectedValueOnce({ kind: "streaming", message: "timed out" });
    await useMusicPlayerStore.getState().playTrack(song("flaky"));

    expect(resolveMusicStream).toHaveBeenCalledTimes(2);
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(useMusicPlayerStore.getState().streamError).toBeNull();
  });
});

describe("Fade when you skip", () => {
  afterEach(() => {
    useAppSettingsStore.setState({ values: {} });
    engine.getCurrentTime.mockReturnValue(0);
  });

  const skipAt = async (seconds: number, values: Record<string, string>) => {
    useAppSettingsStore.setState({ values });
    await useMusicPlayerStore.getState().playQueue([song("a"), song("b")], 0);
    engine.holdForSkip.mockClear();
    engine.armCrossfade.mockClear();
    engine.getCurrentTime.mockReturnValue(seconds);
    useMusicPlayerStore.getState().next();
    await vi.waitFor(() => expect(engine.load).toHaveBeenCalled());
    return engine.holdForSkip.mock.calls.map(([length]) => length);
  };

  it("keeps the song playing while the next one loads, and fades over the chosen length", async () => {
    const on = { [SETTINGS.MUSIC_CROSSFADE_ENABLED]: "true", [SETTINGS.MUSIC_CROSSFADE_SECONDS]: "6" };
    expect(await skipAt(30, on)).toEqual([6]);
    expect(engine.armCrossfade).toHaveBeenCalledWith(6);
  });

  it("blends for a moment when skips don't fade, and cuts a song barely heard", async () => {
    expect(await skipAt(30, {})).toEqual([0.25]);
    expect(await skipAt(30, { [SETTINGS.MUSIC_CROSSFADE_ENABLED]: "true", [SETTINGS.MUSIC_CROSSFADE_ON_SKIP]: "false" })).toEqual([0.25]);
    expect(await skipAt(0.5, {})).toEqual([]);
  });

  it("no longer buffers the next song as soon as one starts", async () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.MUSIC_CROSSFADE_ENABLED]: "true" } });
    vi.mocked(preloadTrack).mockClear();
    await useMusicPlayerStore.getState().playQueue([song("a"), song("b")], 0);
    expect(preloadTrack).not.toHaveBeenCalled();
  });
});

describe("Open the full player for new songs", () => {
  afterEach(() => {
    useAppSettingsStore.setState({ values: {} });
    useMusicPlayerStore.setState({ viewState: "dock" });
  });

  const opensWith = async (play: () => Promise<void>) => {
    useMusicPlayerStore.setState({ viewState: "dock" });
    await play();
    return useMusicPlayerStore.getState().viewState;
  };

  it("opens for a picked song, a queue and a radio", async () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.MUSIC_OPEN_PLAYER_ON_PLAY]: "true" } });
    const { playTrack, playQueue, startRadio } = useMusicPlayerStore.getState();
    expect(await opensWith(() => playTrack(song("a")))).toBe("full");
    expect(await opensWith(() => playQueue([song("a")], 0))).toBe("full");
    expect(await opensWith(() => startRadio(song("a")))).toBe("full");
  });

  it("stays in the dock with the setting off, and for a restored queue", async () => {
    const { playTrack, playQueue, startRadio } = useMusicPlayerStore.getState();
    expect(await opensWith(() => playTrack(song("a")))).toBe("dock");
    expect(await opensWith(() => startRadio(song("a")))).toBe("dock");
    useAppSettingsStore.setState({ values: { [SETTINGS.MUSIC_OPEN_PLAYER_ON_PLAY]: "true" } });
    expect(await opensWith(() => playQueue([song("a")], 0, null, { at: 1, autoplay: false }))).toBe("dock");
  });
});

describe("recovering from a playback error", () => {
  const MEDIA_ERR_NETWORK = 2;
  const MEDIA_ERR_DECODE = 3;
  const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;
  const store = () => useMusicPlayerStore.getState();
  const fail = async (code: number | null) => {
    engine.getErrorCode.mockReturnValue(code);
    const loads = engine.load.mock.calls.length;
    store()._onPlaybackError();
    // A recovery reloads the element; a refusal to recover does not.
    await Promise.resolve();
    await vi.waitFor(() => expect(engine.load.mock.calls.length).toBeGreaterThanOrEqual(loads));
  };

  afterEach(() => {
    vi.useRealTimers();
    engine.getErrorCode.mockReturnValue(null);
  });

  it("looks the track up again and resumes where it stopped", async () => {
    await store().playTrack(song("expiring"));
    useMusicPlayerStore.setState({ progress: 42 });

    store()._onPlaybackError();
    await vi.waitFor(() => expect(engine.seekWhenReady).toHaveBeenLastCalledWith(42));
    expect(store().streamError).toBeNull();
    expect(store().isPlaying).toBe(true);
  });

  it("recovers each expired link up to the limit, then names the failure", async () => {
    await store().playTrack(song("dying"));
    for (let i = 0; i < 3; i++) {
      await fail(MEDIA_ERR_NETWORK);
      await vi.waitFor(() => expect(store().loadingStreamId).toBeNull());
      expect(store().streamError).toBeNull();
    }
    await fail(MEDIA_ERR_NETWORK);
    expect(store().streamErrorKind).toBe("streamExpired");
    expect(store().streamError).not.toContain("Playback failed");
  });

  it("forgives earlier failures after two minutes of clean playback", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await store().playTrack(song("long-pauses"));
    for (let i = 0; i < 3; i++) {
      await fail(MEDIA_ERR_NETWORK);
      await vi.waitFor(() => expect(store().loadingStreamId).toBeNull());
    }
    useMusicPlayerStore.setState({ isBuffering: false, isPlaying: true });
    vi.setSystemTime(Date.now() + 2 * 60_000 + 1);
    store()._syncTime(100, 200);

    await fail(MEDIA_ERR_NETWORK);
    await vi.waitFor(() => expect(store().loadingStreamId).toBeNull());
    expect(store().streamError).toBeNull();
  });

  it("asks for AAC after a decode failure, and stops when AAC fails to decode too", async () => {
    await store().playTrack(song("odd-codec"));
    await fail(MEDIA_ERR_DECODE);
    await vi.waitFor(() =>
      expect(resolveMusicStream).toHaveBeenLastCalledWith("odd-codec", expect.anything(), { codec: "aac" }),
    );
    await vi.waitFor(() => expect(store().loadingStreamId).toBeNull());

    await fail(MEDIA_ERR_DECODE);
    await vi.waitFor(() => expect(store().streamErrorKind).toBe("mediaDecode"));
  });

  it("asks for a fresh link in the same format when YouTube refused the last one", async () => {
    wasMusicLinkRefused.mockResolvedValue(true);
    await store().playTrack(song("refused"));
    for (let i = 0; i < 3; i++) {
      const lookups = resolveMusicStream.mock.calls.length;
      await fail(MEDIA_ERR_SRC_NOT_SUPPORTED);
      await vi.waitFor(() => expect(resolveMusicStream.mock.calls.length).toBe(lookups + 1));
      expect(resolveMusicStream.mock.lastCall?.[2]?.codec ?? null).toBeNull();
      await vi.waitFor(() => expect(store().loadingStreamId).toBeNull());
    }
    await fail(MEDIA_ERR_SRC_NOT_SUPPORTED);
    await vi.waitFor(() => expect(store().streamErrorKind).toBe("streamExpired"));
    wasMusicLinkRefused.mockResolvedValue(false);
  });

  it("leaves the next song alone when the answer comes after a skip", async () => {
    let answer = (_refused: boolean) => {};
    wasMusicLinkRefused.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await store().playQueue([song("skipped"), song("after-skip")], 0);
    await fail(MEDIA_ERR_DECODE);
    await store().playTrack(song("after-skip"));
    const lookups = resolveMusicStream.mock.calls.length;
    answer(false);
    await Promise.resolve();
    expect(resolveMusicStream.mock.calls.length).toBe(lookups);
  });

  it("asks for Opus when the AAC link is the one that could not be decoded", async () => {
    lastMusicStreamSource.mockReturnValue({ usedClient: "VISIONOS", itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"' });
    await store().playTrack(song("aac-refused"));
    await fail(MEDIA_ERR_DECODE);
    await vi.waitFor(() =>
      expect(resolveMusicStream).toHaveBeenLastCalledWith("aac-refused", expect.anything(), { codec: "opus" }),
    );
    lastMusicStreamSource.mockReturnValue(null);
  });

  it("keeps a paused song paused while it recovers", async () => {
    await store().playTrack(song("paused-expiry"));
    store().pause();
    engine.play.mockClear();
    await fail(MEDIA_ERR_NETWORK);
    await vi.waitFor(() => expect(store().loadingStreamId).toBeNull());

    expect(engine.play).not.toHaveBeenCalled();
    expect(store().isPlaying).toBe(false);
  });

  it("waits for the connection to come back, then carries on", async () => {
    await store().playTrack(song("offline"));
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await fail(MEDIA_ERR_NETWORK);
    expect(store().streamErrorKind).toBe("network");
    const lookups = resolveMusicStream.mock.calls.length;

    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(resolveMusicStream.mock.calls.length).toBe(lookups + 1));
    await vi.waitFor(() => expect(store().streamError).toBeNull());
    online.mockRestore();
  });
});

describe("a lookup that times out", () => {
  it("joins the backend walk instead of starting a new one", async () => {
    const { invalidateMusicStream } = await import("../lib/musicStreamResolution");
    resolveMusicStream.mockRejectedValueOnce({ kind: "streaming", message: "timed out", timedOut: true });
    await useMusicPlayerStore.getState().playTrack(song("slow-ladder"));

    expect(resolveMusicStream).toHaveBeenCalledTimes(2);
    expect(invalidateMusicStream).not.toHaveBeenCalledWith("slow-ladder");
  });
});

describe("watching for a stalled connection", () => {
  afterEach(() => vi.useRealTimers());

  it("leaves a song paused during buffering alone", async () => {
    await useMusicPlayerStore.getState().playTrack(song("paused-buffering"));
    vi.useFakeTimers();
    engine.getBufferedEnd.mockReturnValue(10);
    useMusicPlayerStore.getState()._setBuffering(true);
    useMusicPlayerStore.getState().pause();
    engine.play.mockClear();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(resolveMusicStream).toHaveBeenCalledTimes(1);
    expect(engine.play).not.toHaveBeenCalled();

    // A waiting event after the pause starts no watch either.
    useMusicPlayerStore.getState()._setBuffering(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(resolveMusicStream).toHaveBeenCalledTimes(1);
  });

  it("recovers when no data arrives for fifteen seconds", async () => {
    await useMusicPlayerStore.getState().playTrack(song("stalls"));
    vi.useFakeTimers();
    useMusicPlayerStore.setState({ progress: 30 });
    engine.getBufferedEnd.mockReturnValue(10);

    useMusicPlayerStore.getState()._setBuffering(true);
    await vi.advanceTimersByTimeAsync(20_000);

    expect(resolveMusicStream).toHaveBeenCalledTimes(2);
    expect(engine.seekWhenReady).toHaveBeenLastCalledWith(30);
  });

  it("leaves a slow connection alone while bytes keep arriving", async () => {
    await useMusicPlayerStore.getState().playTrack(song("slow"));
    vi.useFakeTimers();
    let buffered = 10;
    engine.getBufferedEnd.mockImplementation(() => (buffered += 1));

    useMusicPlayerStore.getState()._setBuffering(true);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(resolveMusicStream).toHaveBeenCalledTimes(1);
    useMusicPlayerStore.getState()._setBuffering(false);
  });
});

describe("a queue restored at launch", () => {
  const saved = (ids: string[], currentIndex: number, resumeAt: number) => ({
    queue: ids.map(song),
    currentIndex,
    resumeAt,
    queueSource: null,
    unshuffledQueue: null,
    radioQueuedIds: [],
    radioStationActive: false,
  });

  it("shows the song paused, and the first play loads it at the saved position", async () => {
    useMusicPlayerStore.getState().dismiss();
    useMusicPlayerStore.getState().restoreSavedQueue(saved(["restored-a", "restored-b"], 1, 73));

    let state = useMusicPlayerStore.getState();
    expect(state.currentTrack?.id).toBe("restored-b");
    expect(state.isPlaying).toBe(false);
    expect(state.progress).toBe(73);
    const { prefetchMusicStream } = await import("../lib/musicStreamResolution");
    expect(resolveMusicStream).not.toHaveBeenCalled();
    expect(prefetchMusicStream).not.toHaveBeenCalled();

    state.play();
    await vi.waitFor(() => expect(engine.seekWhenReady).toHaveBeenLastCalledWith(73));
    state = useMusicPlayerStore.getState();
    expect(state.isPlaying).toBe(true);
    expect(resolveMusicStream).toHaveBeenCalledWith("restored-b", expect.anything(), expect.anything());
  });

  it("never replaces a song the user already started", async () => {
    await useMusicPlayerStore.getState().playTrack(song("chosen"));
    useMusicPlayerStore.getState().restoreSavedQueue(saved(["old"], 0, 0));
    expect(useMusicPlayerStore.getState().currentTrack?.id).toBe("chosen");
  });
});

describe("setVolume while muted", () => {
  it("unmutes the engine along with the store when the volume is raised", async () => {
    const { useMusicPlayerStore } = await import("./useMusicPlayerStore");
    useMusicPlayerStore.setState({ isMuted: true, volume: 0.5 });
    engine.setMuted.mockClear();

    useMusicPlayerStore.getState().setVolume(0.6);

    expect(engine.setMuted).toHaveBeenCalledWith(false);
    expect(useMusicPlayerStore.getState().isMuted).toBe(false);
  });

  it("stays muted at zero", async () => {
    const { useMusicPlayerStore } = await import("./useMusicPlayerStore");
    useMusicPlayerStore.setState({ isMuted: true, volume: 0.5 });
    engine.setMuted.mockClear();

    useMusicPlayerStore.getState().setVolume(0);

    expect(engine.setMuted).not.toHaveBeenCalled();
    expect(useMusicPlayerStore.getState().isMuted).toBe(true);
  });
});

describe("a song the user paused", () => {
  afterEach(() => {
    platformState.mobile = false;
  });

  it("pauses a song the user paused when it starts by itself on desktop", async () => {
    platformState.mobile = false;
    await useMusicPlayerStore.getState().playTrack(song("woken"));
    useMusicPlayerStore.getState().pause();
    engine.pause.mockClear();
    useMusicPlayerStore.getState()._reflectPlaying(true);

    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(useMusicPlayerStore.getState().isPlaying).toBe(false);
  });

  it("accepts an external background resume on mobile instead of forcing pause back", async () => {
    platformState.mobile = true;
    await useMusicPlayerStore.getState().playTrack(song("bluetooth-resumed"));
    useMusicPlayerStore.getState().pause();
    engine.pause.mockClear();
    useMusicPlayerStore.getState()._reflectPlaying(true);

    expect(engine.pause).not.toHaveBeenCalled();
    expect(useMusicPlayerStore.getState().isPlaying).toBe(true);
  });

  it("follows the element once the user presses play again", async () => {
    await useMusicPlayerStore.getState().playTrack(song("resumed"));
    useMusicPlayerStore.getState().pause();
    useMusicPlayerStore.getState().play();
    engine.pause.mockClear();
    useMusicPlayerStore.getState()._reflectPlaying(true);

    expect(engine.pause).not.toHaveBeenCalled();
    expect(useMusicPlayerStore.getState().isPlaying).toBe(true);
  });
});

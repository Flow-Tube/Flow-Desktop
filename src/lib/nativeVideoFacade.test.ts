import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePlayerStore } from "../store/usePlayerStore";
import { attachFacade, detachFacade, expectSourceSwap, type NativeState } from "./nativeVideoFacade";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

function makeState(overrides: Partial<NativeState> = {}): NativeState {
  return {
    time: 12,
    duration: 120,
    rate: 1,
    playing: false,
    waiting: false,
    wanted: true,
    ready: true,
    failed: false,
    refused: false,
    error: "",
    ended: false,
    width: 1920,
    height: 1080,
    bufferedEnd: 30,
    live: false,
    seekableStart: 0,
    seekableEnd: 120,
    ...overrides,
  };
}

describe("nativeVideoFacade", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invokeMock.mockReset();
    usePlayerStore.setState({ isPlaying: false });
    document.body.innerHTML = '<div id="flow-player-root"><video></video></div>';
  });

  afterEach(() => {
    detachFacade();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("does not flip intent or store to paused while AVPlayer is still loading (!ready)", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "native_player_state") return Promise.resolve(makeState({ ready: false, playing: false, waiting: false }));
      return Promise.resolve(undefined);
    });

    const video = document.querySelector("video")!;
    attachFacade(video, {
      time: 0,
      autoplay: true,
      rate: 1,
      volume: 1,
      muted: false,
      onFailed: vi.fn(),
      onGone: vi.fn(),
    });

    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(video.paused).toBe(false);

    // Advance well past SETTLE_MS (800 ms) while AVPlayer is still loading the HLS manifest.
    await vi.advanceTimersByTimeAsync(1500);

    expect(video.paused).toBe(false);
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it.each([
    { ready: false, failures: 1 },
    { ready: true, failures: 0 },
  ])("gives up on a video that has not loaded after 9 s (ready: $ready)", async ({ ready, failures }) => {
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "native_player_state" ? makeState({ ready, playing: ready }) : undefined),
    );
    const onFailed = vi.fn(() => void detachFacade());
    attachFacade(document.querySelector("video")!, {
      time: 0,
      autoplay: true,
      rate: 1,
      volume: 1,
      muted: false,
      onFailed,
      onGone: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(8500);
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(onFailed).toHaveBeenCalledTimes(failures);
  });

  it("calls a video whose media was refused a failure, not a pause", async () => {
    const state = { current: makeState({ time: 1, playing: true, bufferedEnd: 2 }) };
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "native_player_state" ? state.current : undefined),
    );
    const onFailed = vi.fn(() => void detachFacade());
    const video = document.querySelector("video")!;
    const paused = vi.fn();
    video.addEventListener("pause", paused);
    attachFacade(video, { time: 0, autoplay: true, rate: 1, volume: 1, muted: false, onFailed, onGone: vi.fn() });
    await vi.advanceTimersByTimeAsync(1500);

    state.current = makeState({ time: 2, playing: false, bufferedEnd: 2, failed: true, refused: true, error: "403" });
    await vi.advanceTimersByTimeAsync(300);
    expect(onFailed).toHaveBeenCalledWith({ message: "403", refused: true });
    expect(paused).not.toHaveBeenCalled();
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it("treats a refused stop with buffer still ahead as a failure, not a pause", async () => {
    const state = { current: makeState({ time: 1, playing: true, bufferedEnd: 6 }) };
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "native_player_state" ? state.current : undefined),
    );
    const onFailed = vi.fn(() => void detachFacade());
    const video = document.querySelector("video")!;
    const paused = vi.fn();
    video.addEventListener("pause", paused);
    attachFacade(video, { time: 0, autoplay: true, rate: 1, volume: 1, muted: false, onFailed, onGone: vi.fn() });
    await vi.advanceTimersByTimeAsync(1500);

    state.current = makeState({ time: 2, playing: false, bufferedEnd: 6, failed: false, refused: true, error: "403" });
    await vi.advanceTimersByTimeAsync(300);
    expect(onFailed).toHaveBeenCalledWith({ message: "403", refused: true });
    expect(paused).not.toHaveBeenCalled();
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  describe("when AVPlayer stands still", () => {
    const start = async () => {
      const state = { current: makeState({ time: 12, playing: true }) };
      const plays = { count: 0 };
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "native_player_play") plays.count += 1;
        return Promise.resolve(cmd === "native_player_state" ? state.current : undefined);
      });
      const video = document.querySelector("video")!;
      attachFacade(video, { time: 12, autoplay: true, rate: 1, volume: 1, muted: false, onFailed: vi.fn(), onGone: vi.fn() });
      await vi.advanceTimersByTimeAsync(10_000);
      plays.count = 0;
      return { state, video, plays };
    };

    it("takes a stop on the lock screen for a pause", async () => {
      const { state, video, plays } = await start();
      state.current = makeState({ playing: false, wanted: false });
      await vi.advanceTimersByTimeAsync(600);
      expect(video.paused).toBe(true);
      expect(usePlayerStore.getState().isPlaying).toBe(false);
      expect(plays.count).toBe(0);
    });

    it("waits for a slow seek instead", async () => {
      const { state, video } = await start();
      video.currentTime = 100;
      state.current = makeState({ time: 12, playing: false });
      await vi.advanceTimersByTimeAsync(1500);
      expect(video.paused).toBe(false);
    });

    it("asks once more for a start that didn't last", async () => {
      const { state, video, plays } = await start();
      video.pause();
      void video.play();
      await vi.advanceTimersByTimeAsync(0);
      state.current = makeState({ playing: false });
      await vi.advanceTimersByTimeAsync(1200);
      expect(plays.count).toBe(2);
      expect(video.paused).toBe(false);
      await vi.advanceTimersByTimeAsync(1500);
      expect(plays.count).toBe(2);
      expect(video.paused).toBe(true);
    });
  });

  it("keeps a seek made before the video loaded, and makes it once it has", async () => {
    const state = { current: makeState({ time: 0, ready: false }) };
    const seeks: unknown[] = [];
    invokeMock.mockImplementation((cmd: string, args?: unknown) => {
      if (cmd === "native_player_seek") seeks.push(args);
      return Promise.resolve(cmd === "native_player_state" ? state.current : undefined);
    });
    const video = document.querySelector("video")!;
    attachFacade(video, { time: 0, autoplay: true, rate: 1, volume: 1, muted: false, onFailed: vi.fn(), onGone: vi.fn() });
    video.currentTime = 90;
    await vi.advanceTimersByTimeAsync(5000);
    expect(video.currentTime).toBe(90);

    seeks.length = 0;
    state.current = makeState({ time: 0, playing: true });
    await vi.advanceTimersByTimeAsync(300);
    expect(seeks).toEqual([{ seconds: 90 }]);
    expect(video.currentTime).toBe(90);
  });

  it("starts a player again that says it plays but doesn't move, from where it froze", async () => {
    const state = { current: makeState({ time: 27, playing: true }) };
    const commands: unknown[][] = [];
    let moving = true;
    invokeMock.mockImplementation((cmd: string, args?: unknown) => {
      if (cmd !== "native_player_state") {
        commands.push([cmd, args]);
        return Promise.resolve(undefined);
      }
      if (moving) state.current = { ...state.current, time: state.current.time + 0.25 };
      return Promise.resolve(state.current);
    });
    const video = document.querySelector("video")!;
    const paused = vi.fn();
    video.addEventListener("pause", paused);
    attachFacade(video, { time: 27, autoplay: true, rate: 1, volume: 1, muted: false, onFailed: vi.fn(), onGone: vi.fn() });
    await vi.advanceTimersByTimeAsync(10_000);
    const started = (name: string) => commands.filter(([cmd]) => cmd === name).length;
    expect(started("native_player_pause")).toBe(0);

    commands.length = 0;
    moving = false;
    await vi.advanceTimersByTimeAsync(4600);
    expect(commands).toEqual([
      ["native_player_pause", undefined],
      ["native_player_seek", { seconds: state.current.time }],
      ["native_player_play", undefined],
    ]);
    expect(paused).not.toHaveBeenCalled();
  });

  it("gives up on a video that waits for 20 s while nothing loads, but not on a slow one", async () => {
    const state = { current: makeState({ time: 5, waiting: true, bufferedEnd: 5 }) };
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "native_player_state" ? state.current : undefined),
    );
    const onFailed = vi.fn(() => void detachFacade());
    attachFacade(document.querySelector("video")!, {
      time: 0,
      autoplay: true,
      rate: 1,
      volume: 1,
      muted: false,
      onFailed,
      onGone: vi.fn(),
    });
    for (let i = 1; i <= 5; i += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      state.current = makeState({ time: 5, waiting: true, bufferedEnd: 5 + i / 10 });
    }
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(21_000);
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it("reconciles store isPlaying back to true when AVPlayer is playing while UI thinks it is paused", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "native_player_state") return Promise.resolve(makeState({ ready: true, playing: true }));
      return Promise.resolve(undefined);
    });

    const video = document.querySelector("video")!;
    attachFacade(video, {
      time: 10,
      autoplay: true,
      rate: 1,
      volume: 1,
      muted: false,
      onFailed: vi.fn(),
      onGone: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(300);
    // Simulate UI store getting stuck at false (showing Play icon while video plays).
    usePlayerStore.getState().setIsPlaying(false);
    const playEvents: Event[] = [];
    video.addEventListener("play", (e) => playEvents.push(e));

    await vi.advanceTimersByTimeAsync(1100);

    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(video.paused).toBe(false);
    expect(playEvents.length).toBeGreaterThanOrEqual(1);
  });

  it("serialises pause then play IPC commands in FIFO order", async () => {
    const order: string[] = [];
    let releasePause!: () => void;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "native_player_state") return Promise.resolve(makeState({ ready: true, playing: true }));
      if (cmd === "native_player_pause") {
        order.push("pause:start");
        return new Promise<void>((resolve) => {
          releasePause = () => {
            order.push("pause:end");
            resolve();
          };
        });
      }
      if (cmd === "native_player_play") {
        order.push("play:start");
        return Promise.resolve();
      }
      return Promise.resolve(undefined);
    });

    const video = document.querySelector("video")!;
    attachFacade(video, {
      time: 5,
      autoplay: true,
      rate: 1,
      volume: 1,
      muted: false,
      onFailed: vi.fn(),
      onGone: vi.fn(),
    });

    video.pause();
    void video.play();
    await vi.advanceTimersByTimeAsync(0);

    // `native_player_play` must wait until `native_player_pause` settles so they cannot race in Rust.
    expect(order).toEqual(["pause:start"]);
    releasePause();
    await vi.advanceTimersByTimeAsync(0);

    expect(order).toEqual(["pause:start", "pause:end", "play:start"]);
  });

  describe("while another playlist of the video loads", () => {
    const start = async (state: { current: NativeState }) => {
      invokeMock.mockImplementation((cmd: string) =>
        Promise.resolve(cmd === "native_player_state" ? state.current : undefined),
      );
      const onFailed = vi.fn();
      const video = document.querySelector("video")!;
      attachFacade(video, { time: 0, autoplay: true, rate: 1, volume: 1, muted: false, onFailed, onGone: vi.fn() });
      await vi.advanceTimersByTimeAsync(1500);
      return { video, onFailed };
    };

    it("keeps the place, the length and playing, then follows the new one", async () => {
      const state = { current: makeState({ time: 42, playing: true }) };
      const { video, onFailed } = await start(state);
      const swapFailed = vi.fn();
      state.current = makeState({ time: 0, duration: 0, ready: false, waiting: true, width: 0, height: 0 });
      expectSourceSwap(swapFailed)();
      await vi.advanceTimersByTimeAsync(3000);
      expect(Math.floor(video.currentTime)).toBe(42);
      expect(video.duration).toBe(120);
      expect(video.paused).toBe(false);

      const resized = vi.fn();
      video.addEventListener("resize", resized);
      state.current = makeState({ time: 43, playing: true, width: 2560, height: 1440 });
      await vi.advanceTimersByTimeAsync(300);
      expect(video.videoHeight).toBe(1440);
      expect(resized).toHaveBeenCalled();
      expect(swapFailed).not.toHaveBeenCalled();
      expect(onFailed).not.toHaveBeenCalled();
    });

    it("isn't fooled by a report of the old one, which is ready", async () => {
      const state = { current: makeState({ time: 42, playing: true }) };
      const { video } = await start(state);
      const loaded = vi.fn();
      video.addEventListener("loadedmetadata", loaded);
      const handedOver = expectSourceSwap(vi.fn());
      await vi.advanceTimersByTimeAsync(600);
      state.current = makeState({ time: 0, ready: false, waiting: true });
      handedOver();
      await vi.advanceTimersByTimeAsync(600);
      state.current = makeState({ time: 43, playing: true, width: 854, height: 480 });
      await vi.advanceTimersByTimeAsync(600);
      expect(video.videoHeight).toBe(480);
      // The page seeks to its resume point on this event, which would lose the place.
      expect(loaded).not.toHaveBeenCalled();
    });

    it.each([
      ["fails", makeState({ ready: false, failed: true, error: "no decoder" }), 300, "no decoder"],
      ["never loads", makeState({ ready: false, waiting: true }), 9500, "the video did not load in time"],
    ])("says so once when it %s, without giving the video up", async (_, broken, wait, message) => {
      const state = { current: makeState({ time: 42, playing: true }) };
      const { onFailed } = await start(state);
      const swapFailed = vi.fn(() => {
        state.current = makeState({ time: 42, playing: true });
      });
      state.current = broken;
      expectSourceSwap(swapFailed)();
      await vi.advanceTimersByTimeAsync(wait);
      await vi.advanceTimersByTimeAsync(1000);
      expect(swapFailed).toHaveBeenCalledTimes(1);
      expect(swapFailed).toHaveBeenCalledWith({ message, refused: false });
      expect(onFailed).not.toHaveBeenCalled();
    });
  });
});

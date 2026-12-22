import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePlayerStore } from "../store/usePlayerStore";
import { attachFacade, detachFacade, type NativeState } from "./nativeVideoFacade";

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
    ready: true,
    failed: false,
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
});

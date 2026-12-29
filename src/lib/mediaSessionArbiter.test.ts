import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ mobile: false }));
vi.mock("./platform", () => ({
  get IS_MOBILE_RUNTIME() {
    return runtime.mobile;
  },
}));

import {
  claimMediaSession,
  pauseAllMediaSessionClients,
  refreshMediaSession,
  registerMediaSessionClient,
  reportMediaPosition,
  runMediaCommand,
  setMediaSessionClaimListener,
  syncMediaPlaybackState,
  type MediaSessionClient,
} from "./mediaSessionArbiter";
import { getDiagnosticEvents } from "./diagnostics";

// jsdom has no Media Session, so a stand-in records what the arbiter publishes.
const handlers = new Map<string, MediaSessionActionHandler | null>();
const session = {
  metadata: null as { title: string } | null,
  playbackState: "none" as MediaSessionPlaybackState,
  setActionHandler: (action: string, handler: MediaSessionActionHandler | null) => handlers.set(action, handler),
  setPositionState: vi.fn(),
};

class FakeMetadata {
  title: string;
  constructor(init: MediaMetadataInit) {
    this.title = init.title ?? "";
  }
}

const client = (title: string, playing = false) => {
  const state = { playing };
  const pause = vi.fn(() => {
    state.playing = false;
  });
  const play = vi.fn();
  const c: MediaSessionClient = {
    metadata: () => ({ title }),
    isPlaying: () => state.playing,
    position: () => ({ position: 30, duration: 200 }),
    actions: { play, pause },
    pause,
  };
  return { c, state, play, pause };
};

const unregisters: Array<() => void> = [];
const register = (...args: Parameters<typeof registerMediaSessionClient>) => {
  const unregister = registerMediaSessionClient(...args);
  unregisters.push(unregister);
  return unregister;
};

beforeEach(() => {
  runtime.mobile = false;
  Object.defineProperty(navigator, "mediaSession", { value: session, configurable: true });
  vi.stubGlobal("MediaMetadata", FakeMetadata);
});

afterEach(() => {
  while (unregisters.length) unregisters.pop()?.();
  handlers.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("media session arbiter", () => {
  it("tells other windows when a player here starts, and pauses everything when one there does", () => {
    const listener = vi.fn();
    setMediaSessionClaimListener(listener);
    const music = client("Song", true);
    const video = client("Video", true);
    register("music", music.c);
    register("video", video.c);

    claimMediaSession("video");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(music.pause).toHaveBeenCalled();

    pauseAllMediaSessionClients();
    expect(video.pause).toHaveBeenCalled();
    setMediaSessionClaimListener(null);
  });

  it("keeps music's keys when a paused video re-renders, and hands them over when the video leaves", () => {
    const music = client("Song", true);
    const video = client("Video");
    register("music", music.c);
    const unregisterVideo = register("video", video.c);
    refreshMediaSession("video");
    expect(session.metadata?.title).toBe("Song");

    unregisterVideo();
    expect(session.metadata?.title).toBe("Song");
    handlers.get("pause")?.({ action: "pause" });
    expect(music.pause).toHaveBeenCalled();
  });

  it("gives the keys to the player that starts, and pauses the other one", () => {
    const music = client("Song", true);
    const video = client("Video");
    register("music", music.c);
    register("video", video.c);

    video.state.playing = true;
    claimMediaSession("video");
    expect(music.pause).toHaveBeenCalledTimes(1);
    expect(session.metadata?.title).toBe("Video");
    expect(session.playbackState).toBe("playing");

    handlers.get("play")?.({ action: "play" });
    expect(video.play).toHaveBeenCalled();
    expect(music.play).not.toHaveBeenCalled();
  });

  it("publishes the position at most once a second", () => {
    vi.useFakeTimers();
    const music = client("Song", true);
    register("music", music.c);
    session.setPositionState.mockClear();
    vi.advanceTimersByTime(1_500);

    reportMediaPosition("music");
    reportMediaPosition("music");
    expect(session.setPositionState).toHaveBeenCalledTimes(1);
    expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 30, playbackRate: 1 });
    reportMediaPosition("video");
    expect(session.setPositionState).toHaveBeenCalledTimes(1);
  });

  it("writes playbackRate 0 when paused and active speed when playing", () => {
    const music = client("Song", false);
    music.c.position = () => ({ position: 30, duration: 200, playbackRate: 1.25 });
    register("music", music.c);
    expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 30, playbackRate: 0 });

    music.state.playing = true;
    syncMediaPlaybackState("music");
    expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 30, playbackRate: 1.25 });
  });

  it("repairs drifted playbackState during position updates and force-recommits asynchronously on playing", () => {
    vi.useFakeTimers();
    const music = client("Song", true);
    register("music", music.c);

    // Simulate OS/WebKit leaving playbackState stuck at paused after external pause/resume.
    session.playbackState = "paused";
    vi.advanceTimersByTime(1_500);
    reportMediaPosition("music");
    expect(session.playbackState).toBe("playing");

    // Force-recommit bounces asynchronously through paused -> timer -> playing so WebKit flushes
    // separate IPCs to MPNowPlayingInfoCenter rather than coalescing in a single tick.
    const transitions: MediaSessionPlaybackState[] = [];
    let current: MediaSessionPlaybackState = "playing";
    Object.defineProperty(session, "playbackState", {
      configurable: true,
      get: () => current,
      set: (next: MediaSessionPlaybackState) => {
        current = next;
        transitions.push(next);
      },
    });
    syncMediaPlaybackState("music", true);
    expect(transitions).toEqual(["paused"]);
    vi.advanceTimersByTime(50);
    expect(transitions).toEqual(["paused", "playing"]);

    // Pausing before the bounce completes cancels the pending playing commit.
    transitions.length = 0;
    syncMediaPlaybackState("music", true);
    expect(transitions).toEqual(["paused"]);
    music.state.playing = false;
    syncMediaPlaybackState("music");
    vi.advanceTimersByTime(100);
    expect(current).toBe("paused");

    // Restore plain property for subsequent tests.
    Object.defineProperty(session, "playbackState", {
      configurable: true,
      writable: true,
      value: current,
    });
  });

  it("never suppresses external play after pause on mobile runtimes", () => {
    runtime.mobile = true;
    const music = client("Song", false);
    register("music", music.c);

    handlers.get("pause")?.({ action: "pause" });
    handlers.get("play")?.({ action: "play" });

    expect(music.play).toHaveBeenCalledTimes(1);
  });

  it("clears the controls when the last player goes away", () => {
    const unregister = register("music", client("Song").c);
    unregister();
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
    expect(handlers.get("play")).toBeNull();
  });

  it("logs whether a play came from the system controls or a media key", () => {
    const music = client("Song");
    register("music", music.c);
    handlers.get("play")?.({ action: "play" });
    runMediaCommand("toggle");
    expect(music.play).toHaveBeenCalledTimes(2);
    const messages = getDiagnosticEvents().map((event) => event.message);
    expect(messages).toContain("music play from the system media controls (window visible)");
    expect(messages).toContain("music play from a media key or the tray (window visible)");
  });

  describe("sleep and wake (#890)", () => {
    const system = (action: MediaSessionAction) => handlers.get(action)?.({ action });

    it("keeps a paused player paused through the system's pause and play", () => {
      const music = client("Song");
      register("music", music.c);
      system("pause");
      system("play");
      expect(music.pause).not.toHaveBeenCalled();
      expect(music.play).not.toHaveBeenCalled();
      expect(getDiagnosticEvents().map((event) => event.message)).toContain(
        "music stays paused: the system's Play ended its own pause (window visible)",
      );
      system("play");
      expect(music.play).toHaveBeenCalledTimes(1);
    });

    it("still pauses and resumes a player that was playing", () => {
      const music = client("Song", true);
      register("music", music.c);
      system("pause");
      system("play");
      expect(music.pause).toHaveBeenCalledTimes(1);
      expect(music.play).toHaveBeenCalledTimes(1);
    });

    it("keeps a paused video paused too, while music waits in the background (#944)", () => {
      const music = client("Song");
      const video = client("Video", true);
      register("music", music.c);
      register("video", video.c);
      claimMediaSession("video");
      video.state.playing = false;
      refreshMediaSession("video");
      system("pause");
      system("play");
      expect(video.play).not.toHaveBeenCalled();
      expect(music.play).not.toHaveBeenCalled();
      expect(getDiagnosticEvents().map((event) => event.message)).toContain(
        "video stays paused: the system's Play ended its own pause (window visible)",
      );
    });

    it("plays when something else came between the pause and the play", () => {
      const music = client("Song");
      register("music", music.c);
      system("pause");
      runMediaCommand("next");
      system("play");
      expect(music.play).toHaveBeenCalledTimes(1);
    });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue({ durationSeconds: 42 }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("@tauri-apps/plugin-os", () => ({
  platform: () => "ios",
}));

import {
  clearActiveShortSession,
  consumePendingShortResume,
  getActiveShortSession,
  resetShortSessionForTest,
  returnToShortVideo,
  setActiveShortSession,
  setPendingShortResume,
  setReturnToShortHandler,
  shortItemToAudioTarget,
  updateActiveShortSession,
  type ActiveShortSession,
} from "./iosShortsSession";
import { buildWidgetSnapshot, executeCarPlayCommand } from "./iosCarPlayBridge";
import { keepPictureInCar, opensAsSound, setCarPlayConnected } from "./iosCarPlayListening";
import { useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";
import { usePlayerStore } from "../store/usePlayerStore";

function makeSession(overrides: Partial<ActiveShortSession> = {}): ActiveShortSession {
  return {
    id: "dQw4w9WgXcQ",
    title: "Quick Rust Tip",
    channelName: "Fireship",
    channelId: "UCsBjURrPoezykLs9EqgamOA",
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/oar2.jpg",
    durationSeconds: 45,
    currentTime: 12,
    playbackRate: 1.25,
    isPlaying: true,
    looping: true,
    canGoNext: true,
    canGoPrevious: true,
    queue: [],
    activeIndex: 0,
    play: vi.fn(),
    pause: vi.fn(),
    togglePlayPause: vi.fn(),
    seek: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    switchToAudioOnly: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

describe("iosShortsSession & CarPlay Shorts integration", () => {
  beforeEach(() => {
    resetShortSessionForTest();
    setCarPlayConnected(false);
    useAudioOnlyVideoStore.setState({
      video: null,
      queue: [],
      queueIndex: -1,
      upNext: null,
      isPlaying: false,
      isLoading: false,
      time: 0,
      duration: 0,
      rate: 1,
      error: null,
    });
    usePlayerStore.setState({ currentVideo: null, isPlaying: false });
  });

  it("converts Short items into Audio-Only targets with isShort=true and fallback thumbnail", () => {
    const target = shortItemToAudioTarget({
      id: "abc12345678",
      title: "Cool Short",
      channelName: "Maker",
      channelId: "UC123",
      thumbnailUrl: null,
    });
    expect(target).toEqual({
      videoId: "abc12345678",
      title: "Cool Short",
      channelName: "Maker",
      channelId: "UC123",
      thumbnailUrl: "https://i.ytimg.com/vi/abc12345678/hq720.jpg",
      durationSeconds: null,
      isShort: true,
    });
  });

  it("publishes active Short metadata and controls in buildWidgetSnapshot", () => {
    const session = makeSession();
    setActiveShortSession(session);
    const snapshot = buildWidgetSnapshot(1700000000000);
    expect(snapshot.kind).toBe("video");
    expect(snapshot.itemId).toBe("dQw4w9WgXcQ");
    expect(snapshot.title).toBe("Quick Rust Tip");
    expect(snapshot.subtitle).toBe("Fireship");
    expect(snapshot.isPlaying).toBe(true);
    expect(snapshot.canGoNext).toBe(true);
    expect(snapshot.canGoPrevious).toBe(true);
    expect(snapshot.elapsedSeconds).toBe(12);
    expect(snapshot.durationSeconds).toBe(45);
    expect(snapshot.playbackRate).toBe(1.25);
  });

  it("dispatches remote/widget transport and switchCurrentToAudioOnly to the active Short", async () => {
    const session = makeSession();
    setActiveShortSession(session);

    await executeCarPlayCommand({ id: "1", type: "nextTrack" });
    expect(session.next).toHaveBeenCalledTimes(1);

    await executeCarPlayCommand({ id: "2", type: "previousTrack" });
    expect(session.previous).toHaveBeenCalledTimes(1);

    await executeCarPlayCommand({ id: "3", type: "togglePlayPause" });
    expect(session.togglePlayPause).toHaveBeenCalledTimes(1);

    await executeCarPlayCommand({ id: "4", type: "switchCurrentToAudioOnly" });
    expect(session.switchToAudioOnly).toHaveBeenCalledTimes(1);
  });

  it("only updates or clears the matching Short session ID", () => {
    setActiveShortSession(makeSession({ id: "shortA11111" }));
    updateActiveShortSession("shortB22222", { title: "Wrong" });
    expect(getActiveShortSession()?.title).toBe("Quick Rust Tip");

    updateActiveShortSession("shortA11111", { title: "Hydrated Title" });
    expect(getActiveShortSession()?.title).toBe("Hydrated Title");

    clearActiveShortSession("shortB22222");
    expect(getActiveShortSession()?.id).toBe("shortA11111");

    clearActiveShortSession("shortA11111");
    expect(getActiveShortSession()).toBeNull();
  });

  it("hands off returnToVideo for a Short to returnToShortVideo and records pending resume", () => {
    const navHandler = vi.fn();
    setReturnToShortHandler(navHandler);

    setCarPlayConnected(true);
    expect(opensAsSound("dQw4w9WgXcQ")).toBe(true);

    useAudioOnlyVideoStore.setState({
      video: {
        videoId: "dQw4w9WgXcQ",
        title: "Quick Rust Tip",
        channelName: "Fireship",
        channelId: null,
        thumbnailUrl: null,
        durationSeconds: 45,
        isShort: true,
      },
      time: 18,
      duration: 45,
      rate: 1.5,
      isPlaying: true,
    });

    useAudioOnlyVideoStore.getState().returnToVideo();

    expect(opensAsSound("dQw4w9WgXcQ")).toBe(false);
    expect(navHandler).toHaveBeenCalledWith("dQw4w9WgXcQ", 18, 1.5);
    expect(consumePendingShortResume("dQw4w9WgXcQ")).toEqual({ time: 18, rate: 1.5 });
    expect(consumePendingShortResume("dQw4w9WgXcQ")).toBeNull();
  });

  it("resumes in place when returning to a Short that is already mounted", () => {
    const session = makeSession({ id: "shortC33333" });
    setActiveShortSession(session);
    const navHandler = vi.fn();
    setReturnToShortHandler(navHandler);

    const handled = returnToShortVideo("shortC33333", 21, 1.25);
    expect(handled).toBe(true);
    expect(navHandler).not.toHaveBeenCalled();
    expect(session.seek).toHaveBeenCalledWith(21);
    expect(session.play).toHaveBeenCalledTimes(1);
    setPendingShortResume("shortC33333", 0, 1);
    expect(consumePendingShortResume("shortC33333")).toEqual({ time: 0, rate: 1 });
    keepPictureInCar("shortC33333");
  });
});

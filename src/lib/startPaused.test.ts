import { beforeEach, describe, expect, it } from "vitest";

import { armStartPausedFor } from "./startPaused";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const startPaused = (on: boolean) =>
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.START_VIDEOS_PAUSED]: String(on) } }));
const open = (id: string) => {
  armStartPausedFor(id);
  usePlayerStore.getState().setQueue([video(id)], 0);
};

describe("Start videos paused", () => {
  beforeEach(() => {
    startPaused(false);
    usePlayerStore.setState({ currentVideo: null, queue: [], currentIndex: -1, isPlaying: false, startPausedVideoId: null });
  });

  it("is off by default, so a picked video plays", () => {
    useAppSettingsStore.getState().hydrateSettings({});
    open("a");
    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(usePlayerStore.getState().startPausedVideoId).toBeNull();
  });

  it("opens a picked video paused until play is pressed", () => {
    startPaused(true);
    open("a");
    expect(usePlayerStore.getState()).toMatchObject({ isPlaying: false, startPausedVideoId: "a" });
    usePlayerStore.getState().setIsPlaying(true);
    expect(usePlayerStore.getState()).toMatchObject({ isPlaying: true, startPausedVideoId: null });
  });

  it("leaves the video already playing alone when its card is picked again", () => {
    open("a");
    startPaused(true);
    open("a");
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it("plays whatever comes next, and a queue opened without a pick", () => {
    startPaused(true);
    open("a");
    usePlayerStore.getState().addToQueue(video("b"));
    usePlayerStore.getState().playNext();
    expect(usePlayerStore.getState()).toMatchObject({ isPlaying: true, startPausedVideoId: null });

    usePlayerStore.getState().setQueue([video("c"), video("d")], 0);
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it("forgets a paused open once another video plays", () => {
    usePlayerStore.setState({
      queue: [video("x"), video("a")],
      currentIndex: 1,
      currentVideo: video("a"),
      isPlaying: false,
      startPausedVideoId: "a",
    });
    usePlayerStore.getState().playPrevious();
    expect(usePlayerStore.getState()).toMatchObject({ isPlaying: true, startPausedVideoId: null });
    usePlayerStore.getState().playQueueItem(1);
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });
});

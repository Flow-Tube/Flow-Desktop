import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));

import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";
import { usePlayerStore } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const startPaused = (on: boolean) =>
  useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.START_VIDEOS_PAUSED]: String(on) } }));
const player = () => usePlayerStore.getState();
const open = (id: string) => player().setQueue([video(id)], 0);
const openedPaused = (id: string) => expect(player()).toMatchObject({ currentVideo: { id }, isPlaying: false, startPausedVideoId: id });

describe("Start videos paused", () => {
  beforeEach(() => {
    startPaused(false);
    usePlayerStore.setState({
      currentVideo: null, queue: [], currentIndex: -1, isPlaying: false, startPausedVideoId: null,
      autoplayCandidates: [], repeatMode: "none", pipHandoff: null,
    });
  });

  it("is off by default, so an opened video plays", () => {
    useAppSettingsStore.getState().hydrateSettings({});
    open("a");
    expect(player().isPlaying).toBe(true);
    expect(player().startPausedVideoId).toBeNull();
  });

  it("opens a video paused until play is pressed", () => {
    startPaused(true);
    open("a");
    openedPaused("a");
    player().setIsPlaying(true);
    expect(player()).toMatchObject({ isPlaying: true, startPausedVideoId: null });
  });

  it("leaves the video already open alone when it is opened again", () => {
    open("a");
    startPaused(true);
    open("a");
    expect(player().isPlaying).toBe(true);
  });

  it("opens playlists, Next, Previous and autoplay paused too (#1019)", () => {
    startPaused(true);
    player().setQueue([video("a"), video("b"), video("c")], 0);
    openedPaused("a");
    player().setIsPlaying(true);

    player().playNext();
    openedPaused("b");
    player().setIsPlaying(true);

    player().playPrevious();
    openedPaused("a");

    player().playQueueItem(2);
    openedPaused("c");

    usePlayerStore.setState({ autoplayCandidates: [video("d")] });
    player().playNext(true);
    openedPaused("d");
  });

  it("opens a video reached by a link or Back paused, which starts a stub (#1016, #1019)", () => {
    startPaused(true);
    open("a");
    player().setIsPlaying(true);
    player().setQueue([{ id: "b", title: "", channelName: "" }], 0);
    openedPaused("b");
  });

  it("keeps the state a handoff carries, since that moves playback already open", () => {
    startPaused(true);
    open("a");
    player().setPipHandoff("a", 30, true);
    expect(player()).toMatchObject({ isPlaying: true, startPausedVideoId: null });

    open("b");
    player().setPipHandoff("b", 0, false);
    expect(player()).toMatchObject({ isPlaying: false, startPausedVideoId: null });
  });
});

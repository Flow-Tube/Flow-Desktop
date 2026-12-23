// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMusicPlayerStore } from "../../store/useMusicPlayerStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import type { SongItem } from "../../types/music";
import { playing, startSession } from "./players";

const TRACK = { id: "song", videoId: "song", title: "Song", artists: [] } as unknown as SongItem;
const VIDEO = { id: "aaaaaaaaaaa", title: "Video", channelName: "C" };

afterEach(() => {
  usePlayerStore.setState(usePlayerStore.getInitialState());
  useMusicPlayerStore.setState(useMusicPlayerStore.getInitialState());
});

describe("what plays here, for the other devices", () => {
  it("is the player that played last when both are paused", () => {
    useMusicPlayerStore.setState({ currentTrack: TRACK, isPlaying: true });
    useMusicPlayerStore.setState({ isPlaying: false });
    expect(playing()?.video).toBe("song");
    usePlayerStore.setState({ currentVideo: VIDEO, isPlaying: true });
    usePlayerStore.setState({ isPlaying: false });
    expect(playing()?.video).toBe(VIDEO.id);
    usePlayerStore.setState({ currentVideo: null });
    expect(playing()?.video).toBe("song");
  });

  it("goes on at the handed place in a video that is open already", async () => {
    usePlayerStore.setState({ currentVideo: VIDEO, playbackStartedVideoId: VIDEO.id, isPlaying: false });
    const sought = vi.fn();
    window.addEventListener("flow-player-seek", (event) => sought((event as CustomEvent).detail.time));
    const watch = vi.fn();
    await startSession({ video: VIDEO.id, pos: 603_000, music: false, queue: [VIDEO.id], index: 0, state: "playing" }, watch);
    expect(watch).toHaveBeenCalledWith(VIDEO.id);
    expect(sought).toHaveBeenCalledWith(603);
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });
});

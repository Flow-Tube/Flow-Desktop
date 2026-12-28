import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VideoSummary } from "../types/video";

const loadVideoQueueState = vi.fn<(videoId: string) => Promise<string | null>>();
const getPlaylistDetails = vi.fn();
vi.mock("./streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));
vi.mock("./api/videoQueue", () => ({ loadVideoQueueState: (videoId: string) => loadVideoQueueState(videoId) }));
vi.mock("./api/youtube", async (original) => ({
  ...(await original<object>()),
  getPlaylistDetails: (...args: unknown[]) => getPlaylistDetails(...args),
}));

const { usePlayerStore } = await import("../store/usePlayerStore");
const { playContinueWatching } = await import("./playContinueWatching");
const { serializeVideoQueue } = await import("./videoQueuePersistence");

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const videos = (...ids: string[]) => ids.map(video);
const ids = () => usePlayerStore.getState().queue.map((item) => item.id);
const saved = (missingLaterPages = false, shuffled = false) =>
  serializeVideoQueue(
    {
      queue: videos("a", "b", "c"),
      currentIndex: 1,
      playlistContext: { id: "PL", title: "List", editable: false, reorderable: false },
      unshuffledQueue: shuffled ? videos("c", "b", "a") : null,
      manualQueueIds: new Set(),
    },
    missingLaterPages,
  );

describe("playContinueWatching", () => {
  beforeEach(() => {
    usePlayerStore.getState().clearQueue();
    loadVideoQueueState.mockReset();
    getPlaylistDetails.mockReset();
  });

  it("plays the video inside the playlist it was left in", async () => {
    loadVideoQueueState.mockResolvedValue(saved());
    expect(await playContinueWatching(video("b"))).toBe(true);
    const state = usePlayerStore.getState();
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(state.currentVideo?.id).toBe("b");
    expect(state.currentIndex).toBe(1);
    expect(state.playlistContext?.title).toBe("List");
    expect(loadVideoQueueState).toHaveBeenCalledWith("b");
    expect(getPlaylistDetails).not.toHaveBeenCalled();
  });

  it("takes over from another video, and leaves the same one playing with its queue", async () => {
    usePlayerStore.getState().setQueue([video("x")], 0);
    loadVideoQueueState.mockResolvedValue(saved());
    expect(await playContinueWatching(video("a"))).toBe(true);
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(usePlayerStore.getState().currentIndex).toBe(0);
    loadVideoQueueState.mockClear();
    expect(await playContinueWatching(video("a"))).toBe(true);
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(loadVideoQueueState).not.toHaveBeenCalled();
  });

  it("resumes a shuffled queue on its video instead of starting it over", async () => {
    loadVideoQueueState.mockResolvedValue(saved(false, true));
    await playContinueWatching(video("b"));
    const state = usePlayerStore.getState();
    expect(state.isShuffle).toBe(true);
    expect(state.queueAdvanceVideoId).toBeNull();
    state.toggleShuffle();
    expect(ids()).toEqual(["c", "b", "a"]);
  });

  it("plays the video alone when it has no saved queue, the queue no longer holds it, or it can't be read", async () => {
    for (const state of [null, saved()]) {
      loadVideoQueueState.mockResolvedValue(state);
      await playContinueWatching(video("x"));
      expect(ids()).toEqual(["x"]);
      usePlayerStore.getState().clearQueue();
    }
    loadVideoQueueState.mockRejectedValue(new Error("locked"));
    await playContinueWatching(video("b"));
    expect(ids()).toEqual(["b"]);
  });

  it("reads the later pages the queue was still missing", async () => {
    loadVideoQueueState.mockResolvedValue(saved(true));
    getPlaylistDetails.mockResolvedValue({ id: "PL", title: "List", videos: videos("a", "b", "c", "d"), nextPageToken: null });
    await playContinueWatching(video("b"));
    await vi.waitFor(() => expect(ids()).toEqual(["a", "b", "c", "d"]));
  });

  it("leaves a video that started first alone", async () => {
    loadVideoQueueState.mockImplementation(async () => {
      usePlayerStore.getState().setQueue(videos("other"), 0);
      return saved();
    });
    expect(await playContinueWatching(video("b"))).toBe(false);
    expect(ids()).toEqual(["other"]);
  });
});

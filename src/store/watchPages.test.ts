import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));
const { WATCH_PAGES_LIMIT, findWatchPage, usePlayerStore } = await import("./usePlayerStore");

const player = () => usePlayerStore.getState();
const video = (id: string) => ({ id, title: id, channelName: "c", durationSeconds: 600 });
const ryd = (likes: number) => ({ likes, dislikes: 1 }) as NonNullable<ReturnType<typeof player>["rydData"]>;
const page = (id: string) => findWatchPage(player().watchPages, id);

describe("watch pages", () => {
  beforeEach(() => {
    vi.useRealTimers();
    usePlayerStore.setState({ currentVideo: null, queue: [], currentIndex: -1, watchPages: [], rydData: null, dearrowData: null });
  });

  it("drops the last video's counts and title as soon as the video changes, however it changes", () => {
    const moves = [
      () => player().setCurrentVideo(video("b")),
      () => player().setQueue([video("b")], 0),
      () => player().playQueueItem(1),
      () => player().playPrevious(),
      () => player().removeFromQueue(0),
    ];
    for (const [at, move] of moves.entries()) {
      const start = at === 3 ? 1 : 0;
      player().setQueue([video("a"), video("b")], start);
      usePlayerStore.setState({ rydData: ryd(5), dearrowData: { title: "old" } as never, currentTime: 0 });
      move();
      expect(player().rydData, `move ${at}`).toBeNull();
      expect(player().dearrowData, `move ${at}`).toBeNull();
    }
  });

  it("brings a page back with its counts on return", () => {
    player().setQueue([video("a")], 0);
    player().setWatchPageCache("a", { videoDetails: { id: "a" } as never });
    player().setWatchPageCache("a", { ryd: ryd(5) });
    player().setQueue([video("b")], 0);
    expect(player().rydData).toBeNull();
    player().setQueue([video("a")], 0);
    expect(player().rydData).toEqual(ryd(5));
    expect(page("a")?.videoDetails).toEqual({ id: "a" });
  });

  it("keeps the counts when the same video is opened again", () => {
    player().setQueue([video("a")], 0);
    player().setRydData(ryd(5));
    player().setQueue([video("a")], 0);
    expect(player().rydData).toEqual(ryd(5));
  });

  it("holds a limited number of pages, newest first", () => {
    for (let n = 0; n < WATCH_PAGES_LIMIT + 3; n += 1) player().setWatchPageCache(`v${n}`, {});
    expect(player().watchPages).toHaveLength(WATCH_PAGES_LIMIT);
    expect(page("v0")).toBeNull();
    expect(player().watchPages[0]?.videoId).toBe(`v${WATCH_PAGES_LIMIT + 2}`);
  });

  it("loads live pages and old pages again", () => {
    vi.useFakeTimers();
    player().setQueue([video("live")], 0);
    player().setWatchPageCache("live", { videoDetails: { id: "live", isLive: true } as never });
    player().setWatchPageCache("a", {});
    player().setQueue([video("b")], 0);
    expect(page("live")).toBeNull();
    expect(page("a")).not.toBeNull();
    vi.advanceTimersByTime(20 * 60_000);
    player().setWatchPageCache("a", { ryd: ryd(5) });
    vi.advanceTimersByTime(11 * 60_000);
    player().setQueue([video("c")], 0);
    expect(page("a")).toBeNull();
  });

  it("forgets only the closed video's page", () => {
    player().setQueue([video("a")], 0);
    player().setWatchPageCache("a", {});
    player().setWatchPageCache("b", {});
    player().clearQueue();
    expect(player().watchPages.map((item) => item.videoId)).toEqual(["b"]);
  });
});

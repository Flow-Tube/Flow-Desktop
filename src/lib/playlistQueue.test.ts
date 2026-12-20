import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayerStore, type PlaylistContext } from "../store/usePlayerStore";
import type { VideoSummary } from "../types/video";
import { queueLaterPages } from "./playlistQueue";

vi.mock("./streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const videos = (...ids: string[]) => ids.map(video);
const ids = () => usePlayerStore.getState().queue.map((item) => item.id);
const context = (): PlaylistContext => ({ id: "PL", title: "List", editable: false, reorderable: false });
const first = videos("a", "b", "c");
const all = videos("a", "b", "c", "d", "e", "f");

describe("queueLaterPages", () => {
  beforeEach(() => usePlayerStore.getState().clearQueue());

  it("adds the later pages in order", async () => {
    const playing = context();
    usePlayerStore.getState().setQueue(first, 1, playing);
    await queueLaterPages(playing, first, async () => all);
    expect(ids()).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(usePlayerStore.getState().currentIndex).toBe(1);
  });

  it("mixes them into a shuffled queue, after what played and what was added by hand", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const playing = context();
    usePlayerStore.getState().setQueue(videos("b", "c", "a"), 0, playing, first);
    usePlayerStore.getState().playNext();
    usePlayerStore.getState().addToQueue(video("mine"));
    await queueLaterPages(playing, first, async () => all);
    expect(ids().slice(0, 3)).toEqual(["b", "c", "mine"]);
    expect(ids().slice(3).sort()).toEqual(["a", "d", "e", "f"]);
    expect(ids()[ids().length - 1]).not.toBe("f");
    usePlayerStore.getState().toggleShuffle();
    expect(ids().filter((id) => id !== "mine")).toEqual(["a", "b", "c", "d", "e", "f"]);
    vi.restoreAllMocks();
  });

  it("leaves out what the viewer took out meanwhile", async () => {
    const playing = context();
    usePlayerStore.getState().setQueue(first, 0, playing);
    await queueLaterPages(playing, first, async () => {
      usePlayerStore.getState().removeFromQueue(2);
      return all;
    });
    expect(ids()).toEqual(["a", "b", "d", "e", "f"]);
  });

  it("leaves a newer queue alone, even one of the same playlist", async () => {
    const playing = context();
    usePlayerStore.getState().setQueue(first, 0, playing);
    await queueLaterPages(playing, first, async () => {
      usePlayerStore.getState().setQueue(videos("c"), 0, context());
      return all;
    });
    expect(ids()).toEqual(["c"]);
  });

  it("keeps the queue when the pages can't be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const playing = context();
    usePlayerStore.getState().setQueue(first, 0, playing);
    await queueLaterPages(playing, first, () => Promise.reject(new Error("offline")));
    expect(ids()).toEqual(["a", "b", "c"]);
    vi.restoreAllMocks();
  });
});

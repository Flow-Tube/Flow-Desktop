import { beforeEach, describe, expect, it, vi } from "vitest";

import { isPrivatePlay, notePlayStarted, stopPrivatePlay, startPlay, usePrivatePlayStore } from "./usePrivatePlayStore";
import { usePlayerStore } from "./usePlayerStore";

const video = (id: string) => ({ id, title: id, channelName: "Channel" });
const player = () => usePlayerStore.getState();
const incognito = (id: string) => startPlay("video", true, () => player().setQueue([video(id)], 0));

describe("Play incognito in the video player", () => {
  beforeEach(() => {
    player().clearQueue();
    usePrivatePlayStore.setState({ video: { ids: [], continues: false }, music: { ids: [], continues: false } });
  });

  it("covers what autoplay brings, until the user starts something", () => {
    incognito("a");
    player().setAutoplayCandidates([video("b")]);
    player().playNext(true);
    expect(player().currentVideo?.id).toBe("b");
    expect(isPrivatePlay("video", "b")).toBe(true);

    player().setQueue([video("c")], 0);
    expect(isPrivatePlay("video", "c")).toBe(false);
    player().setAutoplayCandidates([video("d")]);
    player().playNext(true);
    expect(isPrivatePlay("video", "d")).toBe(false);
  });

  it("still knows the item after the next one took over, when its last position is saved", () => {
    incognito("a");
    player().setQueue([video("b")], 0);
    expect(isPrivatePlay("video", "a")).toBe(true);
  });

  it("records the same video again once it is started normally", () => {
    incognito("a");
    player().setQueue([video("b")], 0);
    player().setQueue([video("a")], 0);
    expect(isPrivatePlay("video", "a")).toBe(false);
  });

  it("records it when a playlist started normally reaches it", () => {
    incognito("a");
    player().setQueue([video("b"), video("a"), video("c")], 0);
    player().playNext();
    expect(isPrivatePlay("video", "a")).toBe(false);
    player().playNext();
    expect(isPrivatePlay("video", "c")).toBe(false);
  });

  it("stays private going back in the queue, and keeps the two players apart", () => {
    incognito("a");
    player().addToQueue(video("b"));
    player().playNext();
    expect(isPrivatePlay("video", "b")).toBe(true);
    player().playPrevious();
    expect(isPrivatePlay("video", "a")).toBe(true);
    expect(isPrivatePlay("music", "a")).toBe(false);
  });

  it("follows a video that moved on inside the pop-out", () => {
    incognito("a");
    player().applyPipRemoteState({ video: video("b") });
    expect(isPrivatePlay("video", "b")).toBe(true);
  });

  it("turns off for the item playing and what follows it", () => {
    incognito("a");
    stopPrivatePlay("video", "a");
    expect(isPrivatePlay("video", "a")).toBe(false);
    player().addToQueue(video("b"));
    player().playNext();
    expect(isPrivatePlay("video", "b")).toBe(false);
  });

  it("lasts through a page reload", async () => {
    incognito("a");
    vi.resetModules();
    const reloaded = await import("./usePrivatePlayStore");
    expect(reloaded.isPrivatePlay("video", "a")).toBe(true);
    expect(reloaded.isPrivatePlay("video", "b")).toBe(false);
  });

  it("forgets the oldest past its limit", () => {
    for (let i = 0; i < 300; i++) startPlay("video", true, () => notePlayStarted("video", `v${i}`));
    expect(usePrivatePlayStore.getState().video.ids).toHaveLength(256);
    expect(isPrivatePlay("video", "v299")).toBe(true);
    expect(isPrivatePlay("video", "v0")).toBe(false);
  });
});

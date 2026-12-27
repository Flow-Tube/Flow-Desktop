import { describe, expect, it } from "vitest";

import type { VideoSummary } from "../types/video";
import { parseVideoQueue, serializeVideoQueue, videoQueueKey, type VideoQueueSnapshot } from "./videoQueuePersistence";

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const snapshot = (overrides: Partial<VideoQueueSnapshot> = {}): VideoQueueSnapshot => ({
  queue: ["a", "b", "c"].map(video),
  currentIndex: 1,
  playlistContext: { id: "PL", title: "List", editable: true, reorderable: false },
  unshuffledQueue: null,
  manualQueueIds: new Set(),
  ...overrides,
});
const ids = (videos: VideoSummary[] | null | undefined) => videos?.map((item) => item.id);

describe("the saved video queue", () => {
  it("comes back on the video it was left on, under its playlist", () => {
    const restored = parseVideoQueue(serializeVideoQueue(snapshot({ manualQueueIds: new Set(["c"]) }), false), "b")!;
    expect(ids(restored.queue)).toEqual(["a", "b", "c"]);
    expect(restored.currentIndex).toBe(1);
    expect(restored.playlistContext).toEqual({ id: "PL", title: "List", editable: true, reorderable: false });
    expect([...restored.manualQueueIds]).toEqual(["c"]);
    expect(restored.unshuffledQueue).toBeNull();
    expect(restored.missingLaterPages).toBe(false);
  });

  it("brings back the order turning shuffle off restores", () => {
    const shuffled = snapshot({ queue: ["b", "c", "a"].map(video), currentIndex: 0, unshuffledQueue: ["a", "b", "c"].map(video) });
    expect(ids(parseVideoQueue(serializeVideoQueue(shuffled, false), "b")!.unshuffledQueue)).toEqual(["a", "b", "c"]);
  });

  it("comes back on any video it holds, and for no other", () => {
    const json = serializeVideoQueue(snapshot(), false);
    expect(parseVideoQueue(json, "a")!.currentIndex).toBe(0);
    expect(parseVideoQueue(json, "x")).toBeNull();
  });

  it("is named after its playlist, or its first video in the original order", () => {
    expect(videoQueueKey(snapshot())).toBe("list:PL");
    const byHand = snapshot({ playlistContext: null });
    expect(videoQueueKey(byHand)).toBe("video:a");
    expect(videoQueueKey({ ...byHand, queue: ["c", "a", "b"].map(video), unshuffledQueue: byHand.queue })).toBe("video:a");
  });

  it("is not saved for a video playing alone", () => {
    expect(serializeVideoQueue(snapshot({ queue: [video("a")], currentIndex: 0 }), false)).toBeNull();
    expect(serializeVideoQueue(snapshot({ currentIndex: -1 }), false)).toBeNull();
  });

  it("keeps the videos around the current one when it is long, and doesn't ask for its later pages", () => {
    const queue = Array.from({ length: 1000 }, (_, i) => video(String(i)));
    const middle = parseVideoQueue(serializeVideoQueue(snapshot({ queue, currentIndex: 300 }), true), "300")!;
    expect(middle.queue).toHaveLength(500);
    expect(middle.queue[0]?.id).toBe("250");
    expect(middle.currentIndex).toBe(50);
    expect(middle.missingLaterPages).toBe(false);
    const end = parseVideoQueue(serializeVideoQueue(snapshot({ queue, currentIndex: 999 }), false), "999")!;
    expect(end.queue).toHaveLength(500);
    expect(end.currentIndex).toBe(499);
  });

  it("remembers that later pages were missing", () => {
    expect(parseVideoQueue(serializeVideoQueue(snapshot(), true), "b")!.missingLaterPages).toBe(true);
  });

  it("restores nothing from a broken save", () => {
    for (const json of [null, "not json", "null", "[]", '{"version":2}', '{"version":1,"queue":[{"id":"b"}]}']) {
      expect(parseVideoQueue(json, "b")).toBeNull();
    }
  });
});

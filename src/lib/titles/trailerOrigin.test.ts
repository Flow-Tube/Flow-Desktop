import { describe, expect, it } from "vitest";

import { usePlayerStore } from "../../store/usePlayerStore";
import { isTitleTrailer, teachesYoutube, trailerQueueItem } from "./trailerOrigin";

describe("trailers opened from Movies & TV", () => {
  it("are marked on the queue item and keep the mark as the current video", () => {
    usePlayerStore.getState().setQueue([trailerQueueItem("6r0s41Ju5XA", "Official Trailer")], 0);
    const current = usePlayerStore.getState().currentVideo;
    expect(current?.id).toBe("6r0s41Ju5XA");
    expect(isTitleTrailer(current)).toBe(true);
    usePlayerStore.getState().enrichCurrentVideo("6r0s41Ju5XA", { channelName: "Studio", channelId: "UC123" });
    expect(isTitleTrailer(usePlayerStore.getState().currentVideo)).toBe(true);
  });

  it("teach the YouTube side nothing, while the same video opened from YouTube does", () => {
    expect(teachesYoutube(trailerQueueItem("6r0s41Ju5XA", "Official Trailer"))).toBe(false);
    expect(teachesYoutube({ id: "6r0s41Ju5XA" })).toBe(true);
    expect(teachesYoutube(null)).toBe(false);
  });

  it("leave library files to their own record", () => {
    expect(teachesYoutube({ id: "local_0123456789abcdef" })).toBe(false);
  });
});

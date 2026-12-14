import { describe, expect, it } from "vitest";
import { nextAutoAdvanceVideo, nextOnSkip, upcomingAutoplaySuggestion } from "./autoAdvance";
import type { VideoSummary } from "../types/video";

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "c" });
const on = { autoplay: true, queueAutoplay: true };
const base = { queue: [video("a"), video("b")], currentIndex: 0, repeatMode: "none" as const, autoplayCandidates: [video("r")] };

describe("nextAutoAdvanceVideo", () => {
  it("plays the queue with related autoplay off, the request in issue 344", () => {
    expect(nextAutoAdvanceVideo(base, { autoplay: false, queueAutoplay: true })?.id).toBe("b");
  });

  it("plays no suggestion when the queue ends with related autoplay off", () => {
    expect(nextAutoAdvanceVideo({ ...base, currentIndex: 1 }, { autoplay: false, queueAutoplay: true })).toBeNull();
  });

  it("stops inside a queue with queue autoplay off, even with related autoplay on", () => {
    expect(nextAutoAdvanceVideo(base, { autoplay: true, queueAutoplay: false })).toBeNull();
  });

  it("offers a suggestion past the end of the queue, skipping what is already queued", () => {
    const state = { ...base, currentIndex: 1, autoplayCandidates: [video("a"), video("r")] };
    expect(nextAutoAdvanceVideo(state, on)?.id).toBe("r");
    expect(nextAutoAdvanceVideo(state, { autoplay: true, queueAutoplay: false })?.id).toBe("r");
  });

  it("wraps with repeat all under the queue switch", () => {
    const state = { ...base, currentIndex: 1, repeatMode: "all" as const };
    expect(nextAutoAdvanceVideo(state, on)?.id).toBe("a");
    expect(nextAutoAdvanceVideo(state, { autoplay: true, queueAutoplay: false })).toBeNull();
  });

  it("has nothing to play without a queue", () => {
    expect(nextAutoAdvanceVideo({ ...base, queue: [], currentIndex: -1 }, on)).toBeNull();
  });
});

describe("upcomingAutoplaySuggestion", () => {
  it("names the suggestion once the queue has run out", () => {
    expect(upcomingAutoplaySuggestion({ ...base, currentIndex: 1 }, on)?.id).toBe("r");
  });

  it("stays quiet while the queue still has a next item", () => {
    expect(upcomingAutoplaySuggestion(base, on)).toBeNull();
  });

  it("stays quiet when the queue wraps with repeat all", () => {
    expect(upcomingAutoplaySuggestion({ ...base, currentIndex: 1, repeatMode: "all" }, on)).toBeNull();
  });

  it("stays quiet when the video loops or autoplay is off", () => {
    expect(upcomingAutoplaySuggestion({ ...base, currentIndex: 1, repeatMode: "one" }, on)).toBeNull();
    expect(upcomingAutoplaySuggestion({ ...base, currentIndex: 1 }, { autoplay: false, queueAutoplay: true })).toBeNull();
  });
});

describe("nextOnSkip", () => {
  it("skips to the queue's next item first", () => {
    expect(nextOnSkip(base)?.id).toBe("b");
  });

  it("wraps with repeat all", () => {
    expect(nextOnSkip({ ...base, currentIndex: 1, repeatMode: "all" })?.id).toBe("a");
  });

  it("falls back to a suggestion past the end of the queue, skipping what is already queued", () => {
    expect(nextOnSkip({ ...base, currentIndex: 1, autoplayCandidates: [video("a"), video("r")] })?.id).toBe("r");
  });

  it("has nothing to skip to with no queue left and no suggestion", () => {
    expect(nextOnSkip({ ...base, currentIndex: 1, autoplayCandidates: [] })).toBeNull();
  });
});

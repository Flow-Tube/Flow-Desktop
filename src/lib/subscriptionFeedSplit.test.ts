import { describe, expect, it } from "vitest";
import { splitSubscriptionFeed, type SubscriptionFeedSections } from "./subscriptionFeedSplit";
import type { VideoSummary } from "../types/video";

const sections: SubscriptionFeedSections = {
  showShorts: true,
  showLive: true,
  showVideos: true,
  excludedShortChannels: new Set(),
  finishedShorts: new Set(),
};
const video = (id: string, extra: Partial<VideoSummary> = {}): VideoSummary => ({
  id,
  title: id,
  channelName: "c",
  channelId: "c",
  ...extra,
});
const ids = (split: ReturnType<typeof splitSubscriptionFeed>) => ({
  shorts: split.shortsForShelf.map((s) => s.id),
  regular: split.regularVideos.map((v) => v.id),
});

describe("splitSubscriptionFeed", () => {
  const feed = [video("s", { isShort: true }), video("v"), video("l", { isLive: true })];

  it("sorts Shorts, videos and live into their places", () => {
    expect(ids(splitSubscriptionFeed(feed, sections))).toEqual({ shorts: ["s"], regular: ["l", "v"] });
  });

  it("follows each section's switch", () => {
    expect(ids(splitSubscriptionFeed(feed, { ...sections, showShorts: false })).shorts).toEqual([]);
    expect(ids(splitSubscriptionFeed(feed, { ...sections, showLive: false })).regular).toEqual(["v"]);
    expect(ids(splitSubscriptionFeed(feed, { ...sections, showVideos: false })).regular).toEqual(["l"]);
    expect(
      ids(splitSubscriptionFeed(feed, { ...sections, excludedShortChannels: new Set(["c"]) })).shorts,
    ).toEqual([]);
    expect(
      ids(splitSubscriptionFeed(feed, { ...sections, showShorts: false, allowedShortChannels: new Set(["c"]) })).shorts,
    ).toEqual(["s"]);
  });

  it("leaves nothing to show when every Short is finished, so the page shows its empty state", () => {
    const split = splitSubscriptionFeed([video("s", { isShort: true })], { ...sections, finishedShorts: new Set(["s"]) });
    expect(ids(split)).toEqual({ shorts: [], regular: [] });
  });

  it("puts live streams first, then upcoming ones soonest first, then uploads in feed order", () => {
    const mixed = [
      video("new"),
      video("later", { isUpcoming: true, upcomingStartMs: 3_000 }),
      video("old"),
      video("on-air", { isLive: true }),
      video("sooner", { isUpcoming: true, upcomingStartMs: 2_000 }),
    ];
    expect(ids(splitSubscriptionFeed(mixed, sections)).regular).toEqual(["on-air", "sooner", "later", "new", "old"]);
  });

  it("keeps a stream that already has a length in its upload place", () => {
    const mixed = [video("new"), video("ended", { isLive: true, durationSeconds: 3_600 })];
    expect(ids(splitSubscriptionFeed(mixed, sections)).regular).toEqual(["new", "ended"]);
  });
});

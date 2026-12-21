import { describe, expect, it } from "vitest";
import {
  deleteFeed,
  feedOfFilter,
  moveFeed,
  parseSavedFeeds,
  renameInFeeds,
  saveFeed,
  savedFeedsToStorage,
  togglePinnedFeed,
} from "./subscriptionSavedFeeds";
import { EMPTY_FILTER, type TagFilter } from "./subscriptionTagFilter";

const physics: TagFilter = { ...EMPTY_FILTER, any: [{ kind: "tag", name: "Physics" }] };
const noNews: TagFilter = { ...EMPTY_FILTER, none: [{ kind: "tag", name: "News" }], all: [{ kind: "group", name: "Science" }] };
const feeds = [
  { name: "Physics", filter: physics, pinned: true },
  { name: "Quiet", filter: noNews, pinned: false },
];

describe("saved feeds", () => {
  it("reads back what it stores, and nothing for an empty list", () => {
    expect(parseSavedFeeds(savedFeedsToStorage(feeds))).toEqual(feeds);
    expect(savedFeedsToStorage([])).toBe("");
    expect(parseSavedFeeds("x")).toEqual([]);
  });

  it("drops unreadable entries and repeated names", () => {
    const raw = JSON.stringify([{ name: " A ", filter: physics, pinned: "yes" }, { name: "A" }, { filter: physics }, 4]);
    expect(parseSavedFeeds(raw)).toEqual([{ name: "A", filter: physics, pinned: false }]);
  });

  it("adds a feed last and replaces one of the same name in place", () => {
    expect(saveFeed(feeds, " New ", physics).map((feed) => feed.name)).toEqual(["Physics", "Quiet", "New"]);
    expect(saveFeed(feeds, "Quiet", physics)[1]).toEqual({ name: "Quiet", filter: physics, pinned: false });
    expect(saveFeed(feeds, " ", physics)).toEqual(feeds);
  });

  it("deletes, pins and moves feeds", () => {
    expect(deleteFeed(feeds, "Physics")).toEqual([feeds[1]]);
    expect(togglePinnedFeed(feeds, "Quiet")[1]?.pinned).toBe(true);
    expect(moveFeed(feeds, 1, 0).map((feed) => feed.name)).toEqual(["Quiet", "Physics"]);
  });

  it("follows renamed and deleted tags and groups", () => {
    const renamed = renameInFeeds(feeds, "group", "Science", "Sciences");
    expect(renamed[0]).toBe(feeds[0]);
    expect(renamed[1]?.filter.all).toEqual([{ kind: "group", name: "Sciences" }]);
    expect(renameInFeeds(feeds, "tag", "Physics", null)[0]?.filter).toEqual(EMPTY_FILTER);
  });

  it("finds the feed a filter is", () => {
    expect(feedOfFilter(feeds, { ...EMPTY_FILTER, any: [{ kind: "tag", name: "Physics" }] })?.name).toBe("Physics");
    expect(feedOfFilter(feeds, EMPTY_FILTER)).toBeNull();
  });
});

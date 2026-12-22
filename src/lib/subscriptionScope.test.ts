import { describe, expect, it } from "vitest";
import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import { subscriptionScope, TAG_FILTER_SCOPE } from "./subscriptionScope";
import { EMPTY_FILTER, type TagFilter } from "./subscriptionTagFilter";

const groups: SubscriptionGroup[] = [{ name: "Science", channelIds: ["a", "b"], sortOrder: 0 }];
const tags = [{ name: "Physics", channelIds: ["b", "c"] }];
const physics: TagFilter = { ...EMPTY_FILTER, any: [{ kind: "tag", name: "Physics" }] };
const scienceTerm: TagFilter = { ...EMPTY_FILTER, all: [{ kind: "group", name: "Science" }] };
const base = { selectedGroup: groups[0]!, filter: physics, tags, groups, subscribedIds: ["a", "b", "c", "d"] };

describe("subscriptionScope", () => {
  it("keeps the picked group with groups only, and ignores the tag filter", () => {
    expect(subscriptionScope({ ...base, mode: "groups" })).toBe(groups[0]);
    expect(subscriptionScope({ ...base, mode: "groups", selectedGroup: null })).toBeNull();
  });

  it("filters every channel by tag with tags only, and ignores the picked group", () => {
    expect(subscriptionScope({ ...base, mode: "tags" })).toEqual({ name: TAG_FILTER_SCOPE, channelIds: ["b", "c"], sortOrder: 1 });
    expect(subscriptionScope({ ...base, mode: "tags", filter: EMPTY_FILTER })).toBeNull();
  });

  it("asks nothing of groups with tags only", () => {
    expect(subscriptionScope({ ...base, mode: "tags", filter: scienceTerm })?.channelIds).toEqual(["a", "b", "c", "d"]);
  });

  it("filters inside the picked group with both", () => {
    expect(subscriptionScope({ ...base, mode: "both" })).toEqual({ ...groups[0], channelIds: ["b"] });
    expect(subscriptionScope({ ...base, mode: "both", selectedGroup: null })?.channelIds).toEqual(["b", "c"]);
    expect(subscriptionScope({ ...base, mode: "both", filter: EMPTY_FILTER })).toBe(groups[0]);
    expect(subscriptionScope({ ...base, mode: "both", selectedGroup: null, filter: scienceTerm })?.channelIds).toEqual(["a", "b"]);
  });
});

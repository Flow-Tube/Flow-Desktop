import { describe, expect, it } from "vitest";
import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import { selectedSubscriptionGroup, ungroupedChannelIds, UNGROUPED_GROUP_KEY } from "./subscriptionGroupSelection";

const groups: SubscriptionGroup[] = [
  { name: "Music", channelIds: ["a", "b"], sortOrder: 0 },
  { name: "News", channelIds: ["b", "c"], sortOrder: 1 },
];

describe("ungroupedChannelIds", () => {
  it("keeps the channels that are in no group, in subscription order", () => {
    expect(ungroupedChannelIds(["e", "a", "d", "c"], groups)).toEqual(["e", "d"]);
  });

  it("is every channel when there are no groups", () => {
    expect(ungroupedChannelIds(["a", "b"], [])).toEqual(["a", "b"]);
  });

  it("is empty when every channel is in a group", () => {
    expect(ungroupedChannelIds(["a", "b", "c"], groups)).toEqual([]);
  });
});

describe("selectedSubscriptionGroup", () => {
  it("is nothing for All", () => {
    expect(selectedSubscriptionGroup(null, groups, ["d"])).toBeNull();
  });

  it("finds a real group by name", () => {
    expect(selectedSubscriptionGroup("News", groups, ["d"])).toBe(groups[1]);
  });

  it("is nothing for a group that no longer exists", () => {
    expect(selectedSubscriptionGroup("Gone", groups, ["d"])).toBeNull();
  });

  it("stands the Ungrouped chip in as a group of the channels in no group", () => {
    expect(selectedSubscriptionGroup(UNGROUPED_GROUP_KEY, groups, ["d", "e"])).toEqual({
      name: UNGROUPED_GROUP_KEY,
      channelIds: ["d", "e"],
      sortOrder: 2,
    });
  });

  it("is nothing for the Ungrouped chip while it is not shown", () => {
    expect(selectedSubscriptionGroup(UNGROUPED_GROUP_KEY, groups, null)).toBeNull();
  });

  it("does not mistake a group named Ungrouped for the chip", () => {
    const named = [{ name: "Ungrouped", channelIds: ["a"], sortOrder: 0 }];
    expect(selectedSubscriptionGroup("Ungrouped", named, ["d"])).toBe(named[0]);
  });
});

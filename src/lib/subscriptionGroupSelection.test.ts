import { describe, expect, it } from "vitest";
import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import { selectedSubscriptionGroup, subgroupChips, ungroupedChannelIds, UNGROUPED_GROUP_KEY } from "./subscriptionGroupSelection";
import { groupTree } from "./subscriptionGroupTree";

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

describe("nested groups", () => {
  const nested: SubscriptionGroup[] = [
    { name: "Science", channelIds: ["a"], sortOrder: 0 },
    { name: "Physics", channelIds: ["b", "a"], sortOrder: 1, parent: "Science" },
    { name: "Particles", channelIds: ["c"], sortOrder: 2, parent: "Physics" },
    { name: "Maths", channelIds: ["b"], sortOrder: 3, parent: "Science" },
    { name: "News", channelIds: ["d"], sortOrder: 4 },
  ];
  const rows = groupTree(nested);

  it("shows a parent's channels with those of every group inside it, each once", () => {
    expect(selectedSubscriptionGroup("Science", nested, null)?.channelIds).toEqual(["a", "b", "c"]);
    expect(selectedSubscriptionGroup("Physics", nested, null)?.channelIds).toEqual(["b", "a", "c"]);
    expect(selectedSubscriptionGroup("Particles", nested, null)).toBe(nested[2]);
  });

  it("lists the groups of each level down to the picked one", () => {
    expect(subgroupChips(rows, "Physics")).toEqual({
      top: "Science",
      levels: [
        { parent: "Science", names: ["Physics", "Maths"], active: "Physics" },
        { parent: "Physics", names: ["Particles"], active: null },
      ],
    });
  });

  it("has no extra line for a group without subgroups, All or Ungrouped", () => {
    expect(subgroupChips(rows, "News")).toEqual({ top: "News", levels: [] });
    expect(subgroupChips(rows, null)).toEqual({ top: null, levels: [] });
    expect(subgroupChips(rows, UNGROUPED_GROUP_KEY)).toEqual({ top: null, levels: [] });
  });
});

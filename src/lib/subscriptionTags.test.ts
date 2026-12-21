import { describe, expect, it } from "vitest";
import { deleteTag, followedCount, moveTag, parseTags, saveTag, tagChannel, tagsToStorage } from "./subscriptionTags";

const tags = [
  { name: "Physics", channelIds: ["a", "b"] },
  { name: "Maths", channelIds: ["b"] },
];

describe("subscription tags", () => {
  it("reads back what it stores, and nothing for an empty list", () => {
    expect(parseTags(tagsToStorage(tags))).toEqual(tags);
    expect(tagsToStorage([])).toBe("");
    expect(parseTags("")).toEqual([]);
  });

  it("drops unreadable entries, blank and repeated names, and repeated channels", () => {
    const raw = JSON.stringify([{ name: " Physics ", channelIds: ["a", "a", 3, ""] }, { name: "Physics" }, { name: " " }, 7, { channelIds: [] }]);
    expect(parseTags(raw)).toEqual([{ name: "Physics", channelIds: ["a"] }]);
    expect(parseTags("{not json")).toEqual([]);
    expect(parseTags('{"name":"x"}')).toEqual([]);
  });

  it("adds a new tag last and renames one in place", () => {
    expect(saveTag(tags, null, " Research ", ["c", "c"]).map((tag) => tag.name)).toEqual(["Physics", "Maths", "Research"]);
    expect(saveTag(tags, "Physics", "Science", ["a"])).toEqual([{ name: "Science", channelIds: ["a"] }, tags[1]]);
  });

  it("replaces a tag that already had the new name", () => {
    expect(saveTag(tags, "Physics", "Maths", ["a"])).toEqual([{ name: "Maths", channelIds: ["a"] }]);
    expect(saveTag(tags, null, "Maths", ["c"])).toEqual([tags[0], { name: "Maths", channelIds: ["c"] }]);
  });

  it("ignores a blank name", () => {
    expect(saveTag(tags, "Physics", "  ", [])).toEqual(tags);
  });

  it("deletes and moves tags", () => {
    expect(deleteTag(tags, "Physics")).toEqual([tags[1]]);
    expect(moveTag(tags, 0, 1).map((tag) => tag.name)).toEqual(["Maths", "Physics"]);
    expect(moveTag(tags, 5, 0)).toEqual(tags);
  });

  it("puts a channel on a tag and takes it off", () => {
    expect(tagChannel(tags, "Maths", "a", true)[1]).toEqual({ name: "Maths", channelIds: ["b", "a"] });
    expect(tagChannel(tags, "Physics", "a", false)[0]).toEqual({ name: "Physics", channelIds: ["b"] });
    expect(tagChannel(tags, "Physics", "a", true)).toEqual(tags);
  });

  it("counts only the channels still followed", () => {
    expect(followedCount(tags[0]!, new Set(["a"]))).toBe(1);
  });
});

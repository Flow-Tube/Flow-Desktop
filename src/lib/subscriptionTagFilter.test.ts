import { describe, expect, it } from "vitest";
import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import {
  EMPTY_FILTER,
  filterChannels,
  filterToStorage,
  isEmptyFilter,
  parseTagFilter,
  renameTerm,
  roleOf,
  withRole,
  type FilterTerm,
  type TagFilter,
} from "./subscriptionTagFilter";

const tag = (name: string): FilterTerm => ({ kind: "tag", name });
const group = (name: string): FilterTerm => ({ kind: "group", name });

// The four channels of the issue (#1107).
const tags = [
  { name: "Physics", channelIds: ["A", "B"] },
  { name: "Mathematics", channelIds: ["A", "D"] },
  { name: "Research", channelIds: ["A", "D"] },
  { name: "Programming", channelIds: ["B", "C"] },
  { name: "Education", channelIds: ["B", "D"] },
  { name: "Linux", channelIds: ["C"] },
  { name: "News", channelIds: ["C"] },
];
const groups: SubscriptionGroup[] = [
  { name: "Science", channelIds: ["A"], sortOrder: 0 },
  { name: "Lectures", channelIds: ["D"], sortOrder: 1, parent: "Science" },
];
const everyone = ["A", "B", "C", "D"];
const run = (filter: TagFilter, scope = everyone) => filterChannels(filter, { tags, groups }, scope);
const make = (spec: Partial<TagFilter>): TagFilter => ({ ...EMPTY_FILTER, ...spec });

describe("filterChannels", () => {
  it("keeps everything with no terms", () => {
    expect(run(EMPTY_FILTER)).toEqual(everyone);
  });

  it("Physics AND Mathematics", () => {
    expect(run(make({ all: [tag("Physics"), tag("Mathematics")] }))).toEqual(["A"]);
  });

  it("Physics OR Programming", () => {
    expect(run(make({ any: [tag("Physics"), tag("Programming")] }))).toEqual(["A", "B", "C"]);
  });

  it("Programming AND NOT News", () => {
    expect(run(make({ all: [tag("Programming")], none: [tag("News")] }))).toEqual(["B"]);
  });

  it("(Physics OR Mathematics) AND Research", () => {
    expect(run(make({ any: [tag("Physics"), tag("Mathematics")], all: [tag("Research")] }))).toEqual(["A", "D"]);
  });

  it("everything but one tag", () => {
    expect(run(make({ none: [tag("Linux")] }))).toEqual(["A", "B", "D"]);
  });

  it("counts a group with the groups inside it", () => {
    expect(run(make({ all: [group("Science"), tag("Education")] }))).toEqual(["D"]);
  });

  it("stays inside the scope it is given, in its order", () => {
    expect(run(make({ any: [tag("Education")] }), ["D", "C", "B"])).toEqual(["D", "B"]);
  });

  it("ignores a tag or group that no longer exists", () => {
    expect(run(make({ any: [tag("Gone")], none: [group("Gone")] }))).toEqual(everyone);
    expect(run(make({ any: [tag("Gone"), tag("Linux")] }))).toEqual(["C"]);
  });
});

describe("filter edits", () => {
  it("gives a term one role at a time", () => {
    const filter = withRole(withRole(EMPTY_FILTER, tag("Physics"), "any"), tag("Physics"), "none");
    expect(filter).toEqual(make({ none: [tag("Physics")] }));
    expect(roleOf(filter, tag("Physics"))).toBe("none");
    expect(roleOf(filter, group("Physics"))).toBeNull();
    expect(withRole(filter, tag("Physics"), null)).toEqual(EMPTY_FILTER);
  });

  it("follows a rename and drops a deleted term", () => {
    const filter = make({ any: [tag("Physics"), group("Physics")] });
    expect(renameTerm(filter, "tag", "Physics", "Science")).toEqual(make({ any: [group("Physics"), tag("Science")] }));
    expect(renameTerm(filter, "group", "Physics", null)).toEqual(make({ any: [tag("Physics")] }));
    expect(renameTerm(filter, "tag", "Other", "X")).toBe(filter);
  });

  it("stores and reads back a filter, and nothing for an empty one", () => {
    const filter = make({ any: [tag("Physics")], all: [group("Science")], none: [tag("News")] });
    expect(parseTagFilter(filterToStorage(filter))).toEqual(filter);
    expect(filterToStorage(EMPTY_FILTER)).toBe("");
    expect(isEmptyFilter(parseTagFilter(""))).toBe(true);
  });

  it("drops unreadable terms and keeps a repeated term in its first role", () => {
    const raw = JSON.stringify({ any: [tag("A"), { kind: "x", name: "B" }, { kind: "tag" }], none: [tag("A"), tag("C")], all: "x" });
    expect(parseTagFilter(raw)).toEqual(make({ any: [tag("A")], none: [tag("C")] }));
    expect(parseTagFilter("[1]")).toEqual(EMPTY_FILTER);
    expect(parseTagFilter("nope")).toEqual(EMPTY_FILTER);
  });
});

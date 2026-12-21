import { describe, expect, it } from "vitest";
import type { SubscriptionGroup } from "../store/useSubscriptionStore";
import { branchOf, dragPlace, groupPath, groupTree, openRows, placeGroup, placeGroupLast, railRows, stepPlace, type RailRow } from "./subscriptionGroupTree";

/** "Physics<Science" is Physics inside Science. */
const groups = (...specs: string[]): SubscriptionGroup[] =>
  specs.map((spec, sortOrder) => {
    const [name = "", parent] = spec.split("<");
    return { name, channelIds: [], sortOrder, ...(parent ? { parent } : {}) };
  });

const drawn = (list: readonly SubscriptionGroup[]) => groupTree(list).map((row) => "-".repeat(row.depth) + row.group.name);

const library = groups("Science", "Physics<Science", "Particles<Physics", "Maths<Science", "News");

describe("groupTree", () => {
  it("keeps flat groups as they were", () => {
    expect(drawn(groups("B", "A", "C"))).toEqual(["B", "A", "C"]);
  });

  it("puts each group under its parent whatever the saved order", () => {
    expect(drawn(groups("Particles<Physics", "Maths<Science", "News", "Physics<Science", "Science"))).toEqual([
      "News",
      "Science",
      "-Maths",
      "-Physics",
      "--Particles",
    ]);
  });

  it("shows a group whose parent is gone at the top level", () => {
    expect(drawn(groups("Physics<Gone", "Particles<Physics"))).toEqual(["Physics", "-Particles"]);
  });

  it("breaks a loop at the name that sorts first, in any order", () => {
    const loop = ["C<B", "A<C", "B<A", "D<C"];
    for (const order of [loop, [...loop].reverse()]) {
      expect(drawn(groups(...order))).toEqual(["A", "-B", "--C", "---D"]);
    }
    expect(drawn(groups("A<A"))).toEqual(["A"]);
  });
});

describe("branches", () => {
  const rows = groupTree(library);

  it("finds everything inside a group", () => {
    expect(branchOf(rows, "Science").map((row) => row.group.name)).toEqual(["Science", "Physics", "Particles", "Maths"]);
    expect(branchOf(rows, "News")).toHaveLength(1);
    expect(branchOf(rows, "Gone")).toEqual([]);
  });

  it("names the groups a group is inside", () => {
    expect(groupPath(rows, "Particles")).toEqual(["Science", "Physics", "Particles"]);
    expect(groupPath(rows, "Gone")).toEqual([]);
  });

  it("hides what closed groups hold", () => {
    expect(openRows(rows, new Set(["Physics"])).map((row) => row.group.name)).toEqual(["Science", "Physics", "Maths", "News"]);
    expect(openRows(rows, new Set(["Science", "Physics"])).map((row) => row.group.name)).toEqual(["Science", "News"]);
  });
});

describe("placeGroup", () => {
  it("takes a whole branch into another group", () => {
    const moved = placeGroup(library, "Physics", { parent: "News", after: null });
    expect(drawn(moved)).toEqual(["Science", "-Maths", "News", "-Physics", "--Particles"]);
    expect(moved.map((group) => group.sortOrder)).toEqual([0, 1, 2, 3, 4]);
  });

  it("takes one out to the top level", () => {
    const moved = placeGroup(library, "Maths", { parent: null, after: "Science" });
    expect(drawn(moved)).toEqual(["Science", "-Physics", "--Particles", "Maths", "News"]);
    expect(moved.find((group) => group.name === "Maths")).not.toHaveProperty("parent");
  });

  it("adds one at the end of a group", () => {
    expect(drawn(placeGroupLast(library, "News", "Science"))).toEqual(["Science", "-Physics", "--Particles", "-Maths", "-News"]);
    expect(drawn(placeGroupLast(library, "Physics", null))).toEqual(["Science", "-Maths", "News", "Physics", "-Particles"]);
  });

  it("never puts a group inside itself", () => {
    expect(placeGroup(library, "Science", { parent: "Particles", after: null })).toEqual(library);
  });
});

describe("stepPlace", () => {
  const rows = groupTree(library);
  const step = (name: string, direction: -1 | 1) => {
    const place = stepPlace(rows, name, direction);
    return place && drawn(placeGroup(library, name, place));
  };

  it("passes a whole branch, and stops at the ends of its own level", () => {
    expect(step("News", -1)).toEqual(["News", "Science", "-Physics", "--Particles", "-Maths"]);
    expect(step("Physics", 1)).toEqual(["Science", "-Maths", "-Physics", "--Particles", "News"]);
    expect(step("Maths", 1)).toBeNull();
    expect(step("Particles", -1)).toBeNull();
  });
});

describe("dragPlace", () => {
  const rows = groupTree(library);
  const at = (name: string) => rows.findIndex((row) => row.group.name === name);

  it("nests a row pulled in under the one above", () => {
    expect(dragPlace(rows, at("News"), at("News"), 1)).toEqual({ parent: "Science", after: "Maths", depth: 1 });
    expect(dragPlace(rows, at("News"), at("News"), 5)).toEqual({ parent: "Maths", after: null, depth: 2 });
  });

  it("keeps the level of the rows it lands between", () => {
    expect(dragPlace(rows, at("News"), at("Physics"), 0)).toEqual({ parent: "Science", after: null, depth: 1 });
  });

  it("takes a row pulled out to the top level", () => {
    expect(dragPlace(rows, at("Maths"), at("Maths"), -1)).toEqual({ parent: null, after: "Science", depth: 0 });
  });
});

describe("railRows", () => {
  const order = ["c1", "c2", "c3", "c4"];
  const withChannels = (list: SubscriptionGroup[], channels: Record<string, string[]>) =>
    list.map((group) => ({ ...group, channelIds: channels[group.name] ?? [] }));
  const tree = withChannels(groups("Tech", "Reviews<Tech", "Music"), { Tech: ["c3"], Reviews: ["c4", "c1", "gone"], Music: ["c2"] });
  const lines = (rows: RailRow[]) =>
    rows.map((row) => {
      const indent = "-".repeat(row.depth);
      if (row.kind === "group") return `${indent}${row.group.name}${row.canOpen ? (row.open ? " v" : " >") : ""}`;
      if (row.kind === "channel") return `${indent}@${row.channelId}`;
      return `${indent}${row.showingAll ? "less" : "more"}`;
    });

  it("lists closed groups only", () => {
    expect(lines(railRows(tree, order, new Set(), new Set(), 7))).toEqual(["Tech >", "Music >"]);
  });

  it("puts subgroups first, then the group's own channels in the rail's order", () => {
    expect(lines(railRows(tree, order, new Set(["Tech", "Reviews"]), new Set(), 7))).toEqual([
      "Tech v",
      "-Reviews v",
      "--@c1",
      "--@c4",
      "-@c3",
      "Music >",
    ]);
  });

  it("keeps a closed group's subgroups hidden even when they are open", () => {
    expect(lines(railRows(tree, order, new Set(["Reviews"]), new Set(), 7))).toEqual(["Tech >", "Music >"]);
  });

  it("gives nothing to open to a group with no channels and no subgroups", () => {
    const empty = withChannels(groups("Empty", "Gone"), { Gone: ["unfollowed"] });
    expect(lines(railRows(empty, order, new Set(["Empty", "Gone"]), new Set(), 7))).toEqual(["Empty", "Gone"]);
  });

  it("shows a channel in each group it is in, once per group", () => {
    const both = withChannels(groups("A", "B"), { A: ["c1", "c1"], B: ["c1"] });
    expect(lines(railRows(both, order, new Set(["A", "B"]), new Set(), 7))).toEqual(["A v", "-@c1", "B v", "-@c1"]);
  });

  it("cuts a long group to the limit until it is unfolded", () => {
    const big = withChannels(groups("Big"), { Big: ["c4", "c3", "c2", "c1"] });
    expect(lines(railRows(big, order, new Set(["Big"]), new Set(), 2))).toEqual(["Big v", "-@c1", "-@c2", "-more"]);
    expect(lines(railRows(big, order, new Set(["Big"]), new Set(["Big"]), 2))).toEqual(["Big v", "-@c1", "-@c2", "-@c3", "-@c4", "-less"]);
  });
});

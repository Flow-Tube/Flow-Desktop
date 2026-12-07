import { describe, expect, it } from "vitest";
import { createEntry, type TabHistory } from "./tabHistory";
import {
  addToStack,
  afterStackOf,
  moveTabs,
  normalizeStacks,
  railRuns,
  removeFromStack,
  stackTabs,
  ungroupStack,
  type StackedTabs,
  type TabStack,
} from "./tabStacks";

function tab(id: string, stackId?: string): TabHistory {
  return { id, entries: [createEntry("/")], index: 0, ...(stackId ? { stackId } : {}) };
}

const stack = (id: string, name = ""): TabStack => ({ id, name, color: null, collapsed: false });
const ids = (state: StackedTabs) => state.tabs.map((item) => (item.stackId ? `${item.id}:${item.stackId}` : item.id));

/** Every stack's tabs sit next to each other, and every stack has at least two. */
function expectWellFormed(state: StackedTabs) {
  const seen = new Set<string>();
  let previous: string | undefined;
  for (const item of state.tabs) {
    if (item.stackId && item.stackId !== previous) {
      expect(seen.has(item.stackId)).toBe(false);
      seen.add(item.stackId);
    }
    previous = item.stackId;
  }
  for (const entry of state.stacks) {
    expect(state.tabs.filter((item) => item.stackId === entry.id).length).toBeGreaterThanOrEqual(2);
  }
  expect(state.stacks.map((entry) => entry.id)).toEqual([...seen]);
}

describe("normalizeStacks", () => {
  it("gathers a stack's tabs where its first tab is", () => {
    const state = normalizeStacks({ tabs: [tab("a"), tab("b", "s"), tab("c"), tab("d", "s")], stacks: [stack("s")] });
    expect(ids(state)).toEqual(["a", "b:s", "d:s", "c"]);
    expectWellFormed(state);
  });

  it("dissolves a stack with one tab left and forgets unknown stacks", () => {
    const state = normalizeStacks({ tabs: [tab("a", "s"), tab("b", "gone"), tab("c")], stacks: [stack("s")] });
    expect(ids(state)).toEqual(["a", "b", "c"]);
    expect(state.stacks).toEqual([]);
  });

  it("returns the same objects when nothing changes", () => {
    const input = { tabs: [tab("a", "s"), tab("b", "s"), tab("c")], stacks: [stack("s")] };
    const output = normalizeStacks(input);
    expect(output.tabs).toBe(input.tabs);
    expect(output.stacks).toBe(input.stacks);
  });
});

describe("stack changes", () => {
  const base = (): StackedTabs => ({
    tabs: [tab("a"), tab("b", "s"), tab("c", "s"), tab("d"), tab("e")],
    stacks: [stack("s")],
  });

  it("makes a stack where the first chosen tab was", () => {
    const state = stackTabs(base(), ["e", "a"], stack("t"));
    expect(ids(state)).toEqual(["a:t", "e:t", "b:s", "c:s", "d"]);
    expectWellFormed(state);
  });

  it("takes a tab out of its old stack when it joins a new one", () => {
    const state = stackTabs(base(), ["c", "d"], stack("t"));
    expect(ids(state)).toEqual(["a", "b", "c:t", "d:t", "e"]);
    expectWellFormed(state);
  });

  it("adds tabs to the end of a stack", () => {
    const state = addToStack(base(), ["a", "e"], "s");
    expect(ids(state)).toEqual(["b:s", "c:s", "a:s", "e:s", "d"]);
    expectWellFormed(state);
  });

  it("puts a removed tab just after its stack", () => {
    const grown = addToStack(base(), ["d"], "s");
    const state = removeFromStack(grown, ["b"]);
    expect(ids(state)).toEqual(["a", "c:s", "d:s", "b", "e"]);
    expectWellFormed(state);
  });

  it("dissolves a stack whose second-last tab leaves", () => {
    const state = removeFromStack(base(), ["b"]);
    expect(ids(state)).toEqual(["a", "c", "b", "d", "e"]);
    expect(state.stacks).toEqual([]);
  });

  it("ungroups a stack in place", () => {
    const state = ungroupStack(base(), "s");
    expect(ids(state)).toEqual(["a", "b", "c", "d", "e"]);
    expect(state.stacks).toEqual([]);
  });

  it("moves tabs before another and into or out of a stack", () => {
    expect(ids(moveTabs(base(), ["e"], { beforeId: "c", stackId: "s" }))).toEqual(["a", "b:s", "e:s", "c:s", "d"]);
    expect(ids(moveTabs(base(), ["e"], { beforeId: "a", stackId: null }))).toEqual(["e", "a", "b:s", "c:s", "d"]);
    const leaving = moveTabs(base(), ["b"], { beforeId: null, stackId: null });
    expect(ids(leaving)).toEqual(["a", "c", "d", "e", "b"]);
    expectWellFormed(leaving);
  });

  it("keeps a plain tab dropped between stack tabs out of the stack", () => {
    const state = moveTabs(base(), ["e"], { beforeId: "c", stackId: null });
    expect(ids(state)).toEqual(["a", "b:s", "c:s", "e", "d"]);
    expectWellFormed(state);
  });

  it("finds the end of the stack a tab is in", () => {
    expect(afterStackOf(base().tabs, "b")).toBe("c");
    expect(afterStackOf(base().tabs, "d")).toBe("d");
  });

  it("stays well formed through a run of mixed changes", () => {
    let state = base();
    const steps: Array<(current: StackedTabs) => StackedTabs> = [
      (current) => stackTabs(current, ["d", "e"], stack("t")),
      (current) => moveTabs(current, ["b"], { beforeId: "e", stackId: "t" }),
      (current) => addToStack(current, ["a"], "t"),
      (current) => removeFromStack(current, ["d", "e"]),
      (current) => moveTabs(current, ["c"], { beforeId: "b", stackId: "t" }),
      (current) => ungroupStack(current, "t"),
    ];
    for (const step of steps) {
      state = step(state);
      expectWellFormed(state);
      expect(state.tabs.map((item) => item.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
    }
  });
});

describe("railRuns", () => {
  it("lists plain tabs and stacks with their tabs, in order", () => {
    const runs = railRuns([tab("a"), tab("b", "s"), tab("c", "s"), tab("d")], [stack("s", "Music")]);
    expect(runs.map((run) => (run.kind === "tab" ? run.tab.id : `${run.stack.name}[${run.members.map((m) => m.id).join(",")}]`))).toEqual([
      "a",
      "Music[b,c]",
      "d",
    ]);
  });
});

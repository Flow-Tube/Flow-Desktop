import { describe, expect, it } from "vitest";
import { createEntry, type TabHistory } from "./tabHistory";
import { moveTabs, type StackedTabs, type TabStack } from "./tabStacks";
import { canStackInto, dropZone, keyboardDrop, planDrop, visibleRows, type DragSource, type DropRow, type DropZone } from "./tabDrop";

function tab(id: string, stackId?: string): TabHistory {
  return { id, entries: [createEntry("/")], index: 0, ...(stackId ? { stackId } : {}) };
}

const stack = (id: string, collapsed = false): TabStack => ({ id, name: "", color: null, collapsed });

// a, [S: b c], d, [T: e f]
function layout(collapsedT = false): StackedTabs {
  return {
    tabs: [tab("a"), tab("b", "S"), tab("c", "S"), tab("d"), tab("e", "T"), tab("f", "T")],
    stacks: [stack("S"), stack("T", collapsedT)],
  };
}

const order = (state: StackedTabs) => state.tabs.map((item) => (item.stackId ? `${item.id}:${item.stackId}` : item.id)).join(" ");

/** Plans the drop and applies a move the way the rail does. */
function drop(state: StackedTabs, source: DragSource, row: DropRow, zone: DropZone): string | null {
  const plan = planDrop(state.tabs, state.stacks, source, row, zone);
  if (!plan) return null;
  if (plan.kind === "stack-with") return `stack-with ${plan.targetId} ${plan.ids.join(",")} before ${plan.place.beforeId}`;
  return order(moveTabs(state, plan.ids, plan.target));
}

const tabs = (...ids: string[]): DragSource => ({ kind: "tabs", ids });
const onTab = (id: string): DropRow => ({ kind: "tab", id });
const onStack = (stackId: string): DropRow => ({ kind: "stack", stackId });

describe("dropZone", () => {
  it("splits a row in quarters when stacking is possible", () => {
    expect(dropZone(105, 100, 40, true)).toBe("before");
    expect(dropZone(120, 100, 40, true)).toBe("into");
    expect(dropZone(135, 100, 40, true)).toBe("after");
  });

  it("splits a row in halves when it can't stack", () => {
    expect(dropZone(118, 100, 40, false)).toBe("before");
    expect(dropZone(122, 100, 40, false)).toBe("after");
  });
});

describe("canStackInto", () => {
  it("lets tabs stack onto another tab or a stack, but never a stack", () => {
    expect(canStackInto(tabs("a"), onTab("d"))).toBe(true);
    expect(canStackInto(tabs("a"), onTab("a"))).toBe(false);
    expect(canStackInto(tabs("a"), onStack("S"))).toBe(true);
    expect(canStackInto({ kind: "stack", stackId: "S" }, onTab("d"))).toBe(false);
  });
});

describe("planDrop", () => {
  it("reorders plain tabs", () => {
    expect(drop(layout(), tabs("a"), onTab("d"), "after")).toBe("b:S c:S d a e:T f:T");
    expect(drop(layout(), tabs("d"), onTab("a"), "before")).toBe("d a b:S c:S e:T f:T");
  });

  it("stacks a tab dropped on the middle of a plain tab", () => {
    expect(drop(layout(), tabs("a"), onTab("d"), "into")).toBe("stack-with d a before e");
  });

  it("joins the stack of the tab it lands beside or on", () => {
    expect(drop(layout(), tabs("a"), onTab("b"), "before")).toBe("a:S b:S c:S d e:T f:T");
    expect(drop(layout(), tabs("d"), onTab("b"), "into")).toBe("a b:S d:S c:S e:T f:T");
    expect(drop(layout(), tabs("a"), onTab("c"), "after")).toBe("b:S c:S a:S d e:T f:T");
  });

  it("takes a tab out of its stack when it lands beside a plain tab", () => {
    expect(drop(layout(), tabs("c"), onTab("d"), "after")).toBe("a b d c e:T f:T");
  });

  it("adds a tab dropped on a stack's row to the end of that stack", () => {
    expect(drop(layout(), tabs("a"), onStack("T"), "into")).toBe("b:S c:S d e:T f:T a:T");
  });

  it("keeps a tab outside a stack when it lands above the stack's row", () => {
    expect(drop(layout(), tabs("a"), onStack("T"), "before")).toBe("b:S c:S d a e:T f:T");
  });

  it("puts a tab at the top of an open stack just under its row, and after a folded one", () => {
    expect(drop(layout(), tabs("a"), onStack("T"), "after")).toBe("b:S c:S d a:T e:T f:T");
    expect(drop(layout(true), tabs("a"), onStack("T"), "after")).toBe("b:S c:S d e:T f:T a");
  });

  it("moves picked tabs together, in tab order", () => {
    expect(drop(layout(), tabs("a", "d"), onTab("f"), "after")).toBe("b:S c:S e:T f:T a:T d:T");
  });

  it("skips a neighbour that is moving too", () => {
    // c is dropped after b, but b's neighbour c is the one moving: it stays in place.
    expect(drop(layout(), tabs("c"), onTab("b"), "after")).toBe("a b:S c:S d e:T f:T");
    expect(drop(layout(), tabs("b", "c"), onTab("a"), "after")).toBe("a b c d e:T f:T");
  });

  it("moves a stack whole, beside other stacks rather than into them", () => {
    const S = { kind: "stack", stackId: "S" } as const;
    expect(drop(layout(), S, onTab("d"), "after")).toBe("a d b:S c:S e:T f:T");
    expect(drop(layout(), S, onTab("e"), "after")).toBe("a d e:T f:T b:S c:S");
    expect(drop(layout(), S, onTab("f"), "before")).toBe("a d b:S c:S e:T f:T");
    expect(drop(layout(), S, onStack("T"), "after")).toBe("a d e:T f:T b:S c:S");
    expect(drop(layout(), S, onTab("d"), "into")).toBeNull();
    expect(drop(layout(), S, onStack("S"), "before")).toBeNull();
  });

  it("ignores a drop of tabs onto themselves", () => {
    expect(drop(layout(), tabs("a"), onTab("a"), "after")).toBeNull();
  });
});

/** Applies one Alt+Arrow step and returns the new order. */
function step(state: StackedTabs, source: DragSource, direction: -1 | 1): string | null {
  const move = keyboardDrop(state.tabs, state.stacks, source, direction);
  return move ? drop(state, source, move.row, move.zone) : null;
}

describe("visibleRows", () => {
  it("lists stack rows and hides the tabs of folded stacks", () => {
    const rows = visibleRows(layout(true).tabs, layout(true).stacks).map((row) => (row.kind === "tab" ? row.id : `[${row.stackId}]`));
    expect(rows).toEqual(["a", "[S]", "b", "c", "d", "[T]"]);
  });
});

describe("keyboardDrop", () => {
  it("steps a plain tab into the near end of an open stack", () => {
    expect(step(layout(), tabs("a"), 1)).toBe("a:S b:S c:S d e:T f:T");
    expect(step(layout(), tabs("d"), -1)).toBe("a b:S c:S d:S e:T f:T");
  });

  it("steps a stacked tab out past the stack's edge", () => {
    expect(step(layout(), tabs("c"), 1)).toBe("a b c d e:T f:T");
    expect(step(layout(), tabs("e"), -1)).toBe("a b:S c:S d e f");
  });

  it("steps a stacked tab within its stack", () => {
    expect(step(layout(), tabs("b"), 1)).toBe("a c:S b:S d e:T f:T");
  });

  it("steps a plain tab past a folded stack whole", () => {
    expect(step(layout(true), tabs("d"), 1)).toBe("a b:S c:S e:T f:T d");
  });

  it("steps a stack past a tab or a whole stack", () => {
    const S = { kind: "stack", stackId: "S" } as const;
    expect(step(layout(), S, 1)).toBe("a d b:S c:S e:T f:T");
    expect(step(layout(), S, -1)).toBe("b:S c:S a d e:T f:T");
    const T = { kind: "stack", stackId: "T" } as const;
    expect(step(layout(), T, -1)).toBe("a b:S c:S e:T f:T d");
  });

  it("stops at the ends of the list", () => {
    expect(step(layout(), tabs("a"), -1)).toBeNull();
    expect(step(layout(), tabs("f"), 1)).toBeNull();
  });
});

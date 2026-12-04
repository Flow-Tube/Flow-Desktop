import { describe, expect, it } from "vitest";
import { EMPTY_SELECTION, menuTargets, nextSelection, pruneSelection, selectIntent } from "./tabSelection";

const order = ["a", "b", "c", "d", "e"];
const ids = (selection: { ids: ReadonlySet<string> }) => [...selection.ids].sort();

describe("selectIntent", () => {
  it("uses Cmd on macOS and Ctrl elsewhere, and Shift for a run", () => {
    expect(selectIntent({ ctrlKey: false, metaKey: true, shiftKey: false }, true)).toBe("toggle");
    expect(selectIntent({ ctrlKey: true, metaKey: false, shiftKey: false }, true)).toBe("plain");
    expect(selectIntent({ ctrlKey: true, metaKey: false, shiftKey: false }, false)).toBe("toggle");
    expect(selectIntent({ ctrlKey: false, metaKey: false, shiftKey: true }, false)).toBe("range");
    expect(selectIntent({ ctrlKey: false, metaKey: false, shiftKey: false }, false)).toBe("plain");
  });
});

describe("nextSelection", () => {
  it("starts from the active tab and toggles tabs in and out", () => {
    let selection = nextSelection(EMPTY_SELECTION, "c", "toggle", order, "a");
    expect(ids(selection)).toEqual(["a", "c"]);
    selection = nextSelection(selection, "e", "toggle", order, "a");
    expect(ids(selection)).toEqual(["a", "c", "e"]);
    selection = nextSelection(selection, "a", "toggle", order, "a");
    expect(ids(selection)).toEqual(["c", "e"]);
  });

  it("selects a run from the anchor, or from the active tab", () => {
    expect(ids(nextSelection(EMPTY_SELECTION, "d", "range", order, "b"))).toEqual(["b", "c", "d"]);
    const picked = nextSelection(EMPTY_SELECTION, "e", "toggle", order, "a");
    expect(ids(nextSelection(picked, "c", "range", order, "a"))).toEqual(["c", "d", "e"]);
  });

  it("clears on a plain click", () => {
    const picked = nextSelection(EMPTY_SELECTION, "e", "toggle", order, "a");
    expect(nextSelection(picked, "b", "plain", order, "a")).toBe(EMPTY_SELECTION);
  });
});

describe("pruneSelection and menuTargets", () => {
  it("forgets closed tabs", () => {
    const picked = nextSelection(EMPTY_SELECTION, "e", "toggle", order, "a");
    expect(ids(pruneSelection(picked, ["a", "b"]))).toEqual(["a"]);
    expect(pruneSelection(picked, ["b"])).toBe(EMPTY_SELECTION);
    expect(pruneSelection(picked, order)).toBe(picked);
  });

  it("acts on the selection only when the menu opened on a selected tab", () => {
    const picked = nextSelection(EMPTY_SELECTION, "d", "toggle", order, "b");
    expect(menuTargets(picked, "d", order)).toEqual(["b", "d"]);
    expect(menuTargets(picked, "c", order)).toEqual(["c"]);
  });
});

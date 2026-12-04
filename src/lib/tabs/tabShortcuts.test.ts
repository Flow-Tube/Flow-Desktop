import { describe, expect, it } from "vitest";
import { tabShortcutForKey } from "./tabShortcuts";

const press = (key: string, mods: Partial<{ altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }> = {}) => ({
  key,
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  ...mods,
});

describe("tabShortcutForKey", () => {
  it("uses Ctrl on Windows and Linux", () => {
    expect(tabShortcutForKey(press("t", { ctrlKey: true }), false, true)).toEqual({ kind: "new" });
    expect(tabShortcutForKey(press("W", { ctrlKey: true }), false, true)).toEqual({ kind: "close" });
    expect(tabShortcutForKey(press("3", { ctrlKey: true }), false, true)).toEqual({ kind: "select", position: 2 });
    expect(tabShortcutForKey(press("9", { ctrlKey: true }), false, true)).toEqual({ kind: "select-last" });
    expect(tabShortcutForKey(press("t", { metaKey: true }), false, true)).toBeNull();
  });

  it("uses Cmd on macOS", () => {
    expect(tabShortcutForKey(press("t", { metaKey: true }), true, true)).toEqual({ kind: "new" });
    expect(tabShortcutForKey(press("1", { metaKey: true }), true, true)).toEqual({ kind: "select", position: 0 });
    expect(tabShortcutForKey(press("t", { ctrlKey: true }), true, true)).toBeNull();
  });

  it("cycles with Ctrl+Tab everywhere", () => {
    expect(tabShortcutForKey(press("Tab", { ctrlKey: true }), true, true)).toEqual({ kind: "cycle", step: 1 });
    expect(tabShortcutForKey(press("Tab", { ctrlKey: true, shiftKey: true }), false, true)).toEqual({ kind: "cycle", step: -1 });
  });

  it("opens a window with Cmd+Shift+N on macOS and Ctrl+Shift+N elsewhere", () => {
    expect(tabShortcutForKey(press("N", { metaKey: true, shiftKey: true }), true, true)).toEqual({ kind: "new-window" });
    expect(tabShortcutForKey(press("n", { ctrlKey: true, shiftKey: true }), false, true)).toEqual({ kind: "new-window" });
    expect(tabShortcutForKey(press("n", { ctrlKey: true }), false, true)).toBeNull();
  });

  it("searches tabs with Cmd+Shift+A on macOS and Ctrl+Shift+A elsewhere", () => {
    expect(tabShortcutForKey(press("A", { metaKey: true, shiftKey: true }), true, true)).toEqual({ kind: "search" });
    expect(tabShortcutForKey(press("a", { ctrlKey: true, shiftKey: true }), false, true)).toEqual({ kind: "search" });
    expect(tabShortcutForKey(press("A", { metaKey: true, shiftKey: true }), true, false)).toBeNull();
  });

  it("keeps only the new-window key while tabs are off", () => {
    expect(tabShortcutForKey(press("t", { metaKey: true }), true, false)).toBeNull();
    expect(tabShortcutForKey(press("w", { metaKey: true }), true, false)).toBeNull();
    expect(tabShortcutForKey(press("Tab", { ctrlKey: true }), false, false)).toBeNull();
    expect(tabShortcutForKey(press("n", { ctrlKey: true, shiftKey: true }), false, false)).toEqual({ kind: "new-window" });
  });

  it("reopens a closed tab and moves between tabs as browsers do", () => {
    expect(tabShortcutForKey(press("T", { ctrlKey: true, shiftKey: true }), false, true)).toEqual({ kind: "reopen" });
    expect(tabShortcutForKey(press("T", { metaKey: true, shiftKey: true }), true, true)).toEqual({ kind: "reopen" });
    expect(tabShortcutForKey(press("PageDown", { ctrlKey: true }), false, true)).toEqual({ kind: "cycle", step: 1 });
    expect(tabShortcutForKey(press("ArrowLeft", { metaKey: true, altKey: true }), true, true)).toEqual({ kind: "cycle", step: -1 });
  });

  it("leaves other keys alone", () => {
    expect(tabShortcutForKey(press("t"), false, true)).toBeNull();
    expect(tabShortcutForKey(press("t", { ctrlKey: true, altKey: true }), false, true)).toBeNull();
    expect(tabShortcutForKey(press("0", { ctrlKey: true }), false, true)).toBeNull();
  });
  it("finds T and W on a Russian layout", () => {
    expect(tabShortcutForKey({ ...press("е", { ctrlKey: true }), code: "KeyT" }, false, true)).toEqual({ kind: "new" });
    expect(tabShortcutForKey({ ...press("ц", { metaKey: true }), code: "KeyW" }, true, true)).toEqual({ kind: "close" });
  });
});

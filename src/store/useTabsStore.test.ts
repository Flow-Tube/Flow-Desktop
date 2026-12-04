import { beforeEach, describe, expect, it } from "vitest";
import { NavigationType } from "react-router-dom";
import { activeTab, useTabsStore } from "./useTabsStore";
import { createEntry } from "../lib/tabs/tabHistory";

const paths = () => activeTab(useTabsStore.getState()).entries.map((entry) => entry.pathname);
const index = () => activeTab(useTabsStore.getState()).index;

describe("useTabsStore navigation", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [{ id: "tab-1", entries: [createEntry("/")], index: 0 }],
      activeId: "tab-1",
      action: NavigationType.Pop,
      cause: "history",
      playerTabId: null,
      parked: {},
      titles: {},
    });
  });

  it("starts from the page the window opened on", () => {
    expect(paths()).toEqual(["/"]);
  });

  it("pushes, replaces and walks the active tab's list", () => {
    const { push, replace, go } = useTabsStore.getState();
    push("/feed");
    push("/watch/abc", { from: "feed" });
    expect(useTabsStore.getState().action).toBe(NavigationType.Push);
    replace("/watch/def");
    expect(useTabsStore.getState().action).toBe(NavigationType.Replace);
    expect(paths()).toEqual(["/", "/feed", "/watch/def"]);

    go(-2);
    expect(index()).toBe(0);
    expect(useTabsStore.getState().action).toBe(NavigationType.Pop);
    expect(useTabsStore.getState().lastStep).toBe(-1);
    go(1);
    expect(index()).toBe(1);
    expect(useTabsStore.getState().lastStep).toBe(1);
  });

  it("leaves the state alone when Back has nowhere to go", () => {
    const before = useTabsStore.getState();
    before.go(-1);
    expect(useTabsStore.getState().tabs).toBe(before.tabs);
  });
});

describe("useTabsStore tabs", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [{ id: "tab-1", entries: [createEntry("/")], index: 0 }],
      activeId: "tab-1",
      action: NavigationType.Pop,
      cause: "history",
      playerTabId: null,
      parked: {},
      titles: {},
      closedTabs: [],
    });
  });

  it("reopens the last closed tab with its back and forward list", () => {
    const other = useTabsStore.getState().openTab("/feed", { activate: true });
    useTabsStore.getState().push("/music");
    useTabsStore.getState().closeTab(other);
    expect(useTabsStore.getState().activeId).toBe("tab-1");
    useTabsStore.getState().reopenClosedTab();
    const state = useTabsStore.getState();
    expect(state.activeId).toBe(other);
    expect(paths()).toEqual(["/feed", "/music"]);
    expect(index()).toBe(1);
    expect(state.closedTabs).toEqual([]);
    useTabsStore.getState().reopenClosedTab();
    expect(useTabsStore.getState().tabs).toHaveLength(2);
  });

  it("opens a background tab after the current one, or a foreground one when asked", () => {
    const background = useTabsStore.getState().openTab("/feed");
    expect(useTabsStore.getState().activeId).toBe("tab-1");
    const foreground = useTabsStore.getState().openTab("/music", { activate: true });
    const state = useTabsStore.getState();
    expect(state.tabs.map((tab) => tab.id)).toEqual(["tab-1", foreground, background]);
    expect(state.activeId).toBe(foreground);
    expect(state.cause).toBe("tab");
    expect(paths()).toEqual(["/music"]);
  });

  it("replaces a background tab's page without touching the active one", () => {
    const other = useTabsStore.getState().openTab("/watch/a");
    useTabsStore.getState().replaceInTab(other, "/watch/b");
    const tab = useTabsStore.getState().tabs.find((candidate) => candidate.id === other)!;
    expect(tab.entries.map((entry) => entry.pathname)).toEqual(["/watch/b"]);
    expect(paths()).toEqual(["/"]);
  });

  it("closes a tab with its parked video and hands focus to the neighbour", () => {
    const other = useTabsStore.getState().openTab("/feed");
    useTabsStore.getState().park("tab-1", { videoId: "v", positionSeconds: 1, queue: [], currentIndex: 0, playlistContext: null });
    useTabsStore.getState().setPlayerTab("tab-1");
    useTabsStore.getState().closeTab("tab-1");
    const state = useTabsStore.getState();
    expect(state.activeId).toBe(other);
    expect(state.parked).toEqual({});
    expect(state.playerTabId).toBeNull();
  });

  it("marks a switch as a tab change and ignores unknown tabs", () => {
    const other = useTabsStore.getState().openTab("/feed");
    useTabsStore.getState().push("/music");
    useTabsStore.getState().activateTab("nope");
    expect(useTabsStore.getState().cause).toBe("history");
    useTabsStore.getState().activateTab(other);
    expect(useTabsStore.getState().cause).toBe("tab");
    expect(useTabsStore.getState().action).toBe(NavigationType.Pop);
  });
});

describe("useTabsStore titles and copies", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [{ id: "tab-1", entries: [createEntry("/"), createEntry("/feed")], index: 1 }],
      activeId: "tab-1",
      action: NavigationType.Pop,
      cause: "history",
      playerTabId: null,
      parked: {},
      titles: {},
    });
  });

  it("duplicates a tab's whole list in the background, with fresh keys and its title", () => {
    const source = useTabsStore.getState().tabs[0]!;
    useTabsStore.getState().setTabTitle("tab-1", source.entries[1]!.key, "FlowNeuro");
    useTabsStore.getState().duplicateTab("tab-1");
    const state = useTabsStore.getState();
    const copy = state.tabs[1]!;
    expect(state.activeId).toBe("tab-1");
    expect(copy.entries.map((entry) => entry.pathname)).toEqual(["/", "/feed"]);
    expect(copy.index).toBe(1);
    expect(copy.entries[1]!.key).not.toBe(source.entries[1]!.key);
    expect(state.titles[copy.id]).toEqual({ key: copy.entries[1]!.key, text: "FlowNeuro" });
  });

  it("names a background tab from where it was opened until its page names itself", () => {
    const id = useTabsStore.getState().openTab("/watch/abc", { title: "  A video  " });
    const tab = useTabsStore.getState().tabs.find((candidate) => candidate.id === id)!;
    expect(useTabsStore.getState().titles[id]).toEqual({ key: tab.entries[0]!.key, text: "A video" });

    const blank = useTabsStore.getState().openTab("/watch/def", { title: "   " });
    expect(useTabsStore.getState().titles[blank]).toBeUndefined();
  });

  it("keeps the same title object when nothing changed", () => {
    useTabsStore.getState().setTabTitle("tab-1", "k", "Home");
    const before = useTabsStore.getState().titles;
    useTabsStore.getState().setTabTitle("tab-1", "k", "Home");
    expect(useTabsStore.getState().titles).toBe(before);
  });

  it("keeps only one tab, which takes over the player", () => {
    const other = useTabsStore.getState().openTab("/music");
    useTabsStore.getState().setTabTitle(other, "k", "Music");
    useTabsStore.getState().park("tab-1", { videoId: "v", positionSeconds: 1, queue: [], currentIndex: 0, playlistContext: null });
    useTabsStore.getState().setPlayerTab(other);
    useTabsStore.getState().keepOnlyTab("tab-1");
    const state = useTabsStore.getState();
    expect(state.tabs.map((tab) => tab.id)).toEqual(["tab-1"]);
    expect(state.activeId).toBe("tab-1");
    expect(state.playerTabId).toBe("tab-1");
    expect(state.parked).toEqual({});
    expect(state.titles).toEqual({});
  });

  it("drops a closed tab's title", () => {
    const other = useTabsStore.getState().openTab("/music");
    useTabsStore.getState().setTabTitle(other, "k", "Music");
    useTabsStore.getState().closeTab(other);
    expect(useTabsStore.getState().titles).toEqual({});
  });
});

describe("useTabsStore stacks", () => {
  const tab = (id: string, path = "/", stackId?: string) => ({
    id,
    entries: [createEntry(path)],
    index: 0,
    ...(stackId ? { stackId } : {}),
  });
  const ids = () => useTabsStore.getState().tabs.map((item) => (item.stackId ? `${item.id}:${item.stackId}` : item.id));

  beforeEach(() => {
    useTabsStore.setState({
      tabs: [tab("a"), tab("b", "/", "s"), tab("c", "/", "s"), tab("d")],
      stacks: [{ id: "s", name: "Music", color: "teal", collapsed: false }],
      activeId: "b",
      action: NavigationType.Pop,
      cause: "history",
      playerTabId: null,
      parked: {},
      titles: {},
      closedTabs: [],
    });
  });

  it("opens a link from a stacked tab inside its stack, and a fresh tab after the stack", () => {
    const link = useTabsStore.getState().openTab("/watch/x");
    expect(ids()).toEqual(["a", "b:s", `${link}:s`, "c:s", "d"]);
    const fresh = useTabsStore.getState().openTab("/", { activate: true, outsideStack: true });
    expect(ids()).toEqual(["a", "b:s", `${link}:s`, "c:s", fresh, "d"]);
  });

  it("copies a stacked tab into the same stack", () => {
    useTabsStore.getState().duplicateTab("c");
    expect(ids().filter((id) => id.endsWith(":s"))).toHaveLength(3);
  });

  it("opens a folded stack when you go to one of its tabs", () => {
    useTabsStore.setState({ activeId: "a" });
    useTabsStore.getState().setStackCollapsed("s", true);
    useTabsStore.getState().activateTab("c");
    expect(useTabsStore.getState().stacks[0]?.collapsed).toBe(false);
  });

  it("dissolves a stack when it is down to one tab, and reopens its tab as a plain one", () => {
    useTabsStore.getState().closeTab("c");
    expect(ids()).toEqual(["a", "b", "d"]);
    expect(useTabsStore.getState().stacks).toEqual([]);
    useTabsStore.getState().reopenClosedTab();
    expect(ids()).toEqual(["a", "b", "c", "d"]);
  });

  it("reopens a closed tab into its stack while the stack is still there", () => {
    useTabsStore.getState().addTabsToStack(["d"], "s");
    useTabsStore.setState({ activeId: "a" });
    useTabsStore.getState().closeTab("b");
    useTabsStore.getState().reopenClosedTab();
    expect(ids()).toEqual(["a", "c:s", "d:s", "b:s"]);
  });

  it("makes, renames, ungroups and keeps only one tab", () => {
    const store = useTabsStore.getState();
    expect(store.createStack(["a"])).toBeNull();
    const made = store.createStack(["a", "d"], { name: "Later" })!;
    expect(ids()).toEqual([`a:${made}`, `d:${made}`, "b:s", "c:s"]);
    useTabsStore.getState().editStack(made, { name: "  Watch later  ", color: "red" });
    expect(useTabsStore.getState().stacks.find((stack) => stack.id === made)).toMatchObject({ name: "Watch later", color: "red" });
    useTabsStore.getState().ungroupStack(made);
    expect(ids()).toEqual(["a", "d", "b:s", "c:s"]);
    useTabsStore.getState().keepOnlyTab("b");
    expect(ids()).toEqual(["b"]);
    expect(useTabsStore.getState().stacks).toEqual([]);
  });

  it("brings a dissolved stack back when Undo puts its tabs back", () => {
    const store = useTabsStore.getState();
    const closing = store.tabs[2]!;
    const stack = store.stacks[0]!;
    store.closeTab("c");
    useTabsStore.getState().reinsertClosedTabs([{ tab: closing, position: 2, stack, stackMates: ["b"] }]);
    expect(ids()).toEqual(["a", "b:s", "c:s", "d"]);
    expect(useTabsStore.getState().stacks).toEqual([stack]);
  });
});

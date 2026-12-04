import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavigationType } from "react-router-dom";
import type { VideoSummary } from "../../types/video";

vi.mock("../streamResolution", () => ({ prefetchStreamInfo: vi.fn() }));

const { usePlayerStore } = await import("../../store/usePlayerStore");
const { useTabsStore } = await import("../../store/useTabsStore");
const { useUiStore } = await import("../../store/useUiStore");
const { createEntry } = await import("./tabHistory");
const { installTabPlaybackSync } = await import("./tabPlayback");
const { closeDuplicateTabs, closeDuplicateTabsWithUndo } = await import("./closeDuplicateTabs");

const video = (id: string): VideoSummary => ({ id, title: id, channelName: "Flow" });
const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));
const ids = () => useTabsStore.getState().tabs.map((tab) => tab.id);
const parkedVideo = { videoId: "v", positionSeconds: 42, queue: [video("v")], currentIndex: 0, playlistContext: null };

let uninstall: () => void;

beforeEach(() => {
  useTabsStore.setState({
    tabs: [
      { id: "a", entries: [createEntry("/")], index: 0 },
      { id: "b", entries: [createEntry("/watch/v")], index: 0 },
      { id: "c", entries: [createEntry("/feed")], index: 0 },
      { id: "d", entries: [createEntry("/watch/v?t=30")], index: 0 },
      { id: "e", entries: [createEntry("/")], index: 0 },
    ],
    activeId: "e",
    action: NavigationType.Pop,
    cause: "history",
    playerTabId: null,
    parked: {},
    titles: {},
    closedTabs: [],
    stacks: [],
  });
  uninstall = installTabPlaybackSync();
});

afterEach(() => {
  uninstall();
  usePlayerStore.getState().clearQueue();
  usePlayerStore.setState({ pipHandoff: null });
});

describe("closeDuplicateTabs", () => {
  it("keeps the active copy and the first of the others", () => {
    expect(closeDuplicateTabs().map((item) => item.tab.id)).toEqual(["a", "d"]);
    expect(ids()).toEqual(["b", "c", "e"]);
    expect(useTabsStore.getState().activeId).toBe("e");
  });

  it("keeps the video playing when its tab is the copy that closes", async () => {
    useTabsStore.setState({ activeId: "d" });
    usePlayerStore.getState().setQueue([video("v")], 0);
    await flush();
    useTabsStore.setState({ playerTabId: "b" });

    closeDuplicateTabs();
    expect(ids()).toEqual(["a", "c", "d"]);
    expect(useTabsStore.getState().playerTabId).toBe("d");
    expect(usePlayerStore.getState().currentVideo?.id).toBe("v");
  });

  it("hands a paused video to the copy that stays", () => {
    useTabsStore.setState({ activeId: "b", parked: { d: parkedVideo } });
    const closed = closeDuplicateTabs();
    expect(useTabsStore.getState().parked).toEqual({ b: parkedVideo });
    expect(closed.find((item) => item.tab.id === "d")?.parked).toBeUndefined();
  });

  it("does nothing when every tab is on its own page", () => {
    useTabsStore.setState({ tabs: useTabsStore.getState().tabs.slice(1, 3) });
    expect(closeDuplicateTabs()).toEqual([]);
  });
});

describe("closeDuplicateTabsWithUndo", () => {
  it("counts what closed and puts every tab back in its place on Undo", () => {
    const key = useTabsStore.getState().tabs[3]!.entries[0]!.key;
    useTabsStore.setState({ titles: { d: { key, text: "Video" } } });
    closeDuplicateTabsWithUndo();
    const toast = useUiStore.getState().toast;
    expect(toast?.message).toBe("Closed 2 duplicate tabs");

    toast?.actions[0]?.onSelect?.();
    expect(ids()).toEqual(["a", "b", "c", "d", "e"]);
    expect(useTabsStore.getState().titles.d?.text).toBe("Video");
    expect(useTabsStore.getState().closedTabs).toEqual([]);
  });

  it("brings back a stack that closing a copy dissolved", () => {
    useTabsStore.setState({
      tabs: [
        { id: "a", entries: [createEntry("/watch/v")], index: 0, stackId: "s" },
        { id: "b", entries: [createEntry("/watch/v")], index: 0, stackId: "s" },
        { id: "c", entries: [createEntry("/")], index: 0 },
      ],
      stacks: [{ id: "s", name: "Stack", color: null, collapsed: false }],
      activeId: "c",
    });
    closeDuplicateTabsWithUndo();
    expect(useTabsStore.getState().stacks).toEqual([]);
    useUiStore.getState().toast?.actions[0]?.onSelect?.();
    expect(useTabsStore.getState().tabs.map((tab) => tab.stackId)).toEqual(["s", "s", undefined]);
    expect(useTabsStore.getState().stacks).toHaveLength(1);
  });
});

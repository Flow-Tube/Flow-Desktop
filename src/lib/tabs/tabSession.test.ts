import { describe, expect, it } from "vitest";
import { createEntry, type TabHistory } from "./tabHistory";
import { parseTabSession, restoreTabSession, serializeTabSession } from "./tabSession";

const parked = (videoId: string, positionSeconds: number) => ({
  videoId,
  positionSeconds,
  queue: [{ id: videoId, title: videoId, channelName: "Flow" }],
  currentIndex: 0,
  playlistContext: null,
});

const tabs: TabHistory[] = [
  { id: "a", entries: [createEntry("/"), createEntry("/watch/p", { from: "home" })], index: 1 },
  { id: "b", entries: [createEntry("/search?q=lofi")], index: 0 },
  { id: "c", entries: [createEntry("/watch/n")], index: 0 },
];

describe("tab session", () => {
  it("saves pages, titles and videos, filing the playing video under its tab", () => {
    const session = serializeTabSession({
      tabs,
      activeId: "b",
      parked: { c: parked("n", 30) },
      titles: { a: "Video P" },
      playing: { tabId: "a", video: parked("p", 12) },
      stacks: [],
    });
    expect(session.active).toBe(1);
    expect(session.tabs[0]).toEqual({
      entries: [{ pathname: "/", search: "", hash: "" }, { pathname: "/watch/p", search: "", hash: "" }],
      index: 1,
      title: "Video P",
      parked: parked("p", 12),
    });
    expect(session.tabs[1]?.entries[0]).toEqual({ pathname: "/search", search: "?q=lofi", hash: "" });
    expect(session.tabs[2]?.parked).toEqual(parked("n", 30));
    expect(session.stacks).toBeUndefined();
  });

  it("leaves out what was played incognito", () => {
    const save = (list: TabHistory[], secret: string) =>
      serializeTabSession({
        tabs: list,
        activeId: list[0]!.id,
        parked: { c: parked("n", 30) },
        titles: { a: "Video P" },
        playing: { tabId: "a", video: parked("p", 12) },
        stacks: [],
        isPrivate: (id) => id === secret,
      });
    const played = save(tabs, "p");
    expect(played.tabs[0]).toEqual({ entries: [{ pathname: "/", search: "", hash: "" }], index: 0, title: null, parked: null });
    expect(played.tabs[2]?.parked).toEqual(parked("n", 30));
    // A tab with nothing else in it goes, and the window's only tab turns into Home.
    expect(save(tabs, "n").tabs).toHaveLength(2);
    expect(JSON.stringify(save([tabs[2]!], "n"))).not.toContain("/watch/n");
    expect(save([tabs[2]!], "n").tabs[0]?.entries).toEqual([{ pathname: "/", search: "", hash: "" }]);
  });

  it("round-trips stacks with their name, colour and fold", () => {
    const stacked: TabHistory[] = [tabs[0]!, { ...tabs[1]!, stackId: "s" }, { ...tabs[2]!, stackId: "s" }];
    const stack = { id: "s", name: "Music", color: "teal", collapsed: true };
    const raw = JSON.stringify(serializeTabSession({ tabs: stacked, activeId: "a", parked: {}, titles: {}, playing: null, stacks: [stack] }));
    expect(JSON.parse(raw).version).toBe(1);

    const restored = restoreTabSession(parseTabSession(raw)!);
    expect(restored.stacks).toHaveLength(1);
    expect(restored.stacks[0]).toMatchObject({ name: "Music", color: "teal", collapsed: true });
    const stackId = restored.stacks[0]!.id;
    expect(stackId).not.toBe("s");
    expect(restored.tabs.map((tab) => tab.stackId)).toEqual([undefined, stackId, stackId]);
  });

  it("restores a session saved before stacks as plain tabs", () => {
    const raw = JSON.stringify({ version: 1, active: 0, tabs: [{ entries: [{ pathname: "/", search: "", hash: "" }], index: 0, title: null, parked: null }] });
    const restored = restoreTabSession(parseTabSession(raw)!);
    expect(restored.stacks).toEqual([]);
    expect(restored.tabs[0]?.stackId).toBeUndefined();
  });

  it("drops stack indexes that point at nothing, and a stack left with one tab", () => {
    const page = { entries: [{ pathname: "/", search: "", hash: "" }], index: 0, title: null, parked: null };
    const raw = JSON.stringify({
      version: 1,
      active: 0,
      tabs: [{ ...page, stack: 0 }, { ...page, stack: 7 }, { ...page, stack: 1 }, { ...page, stack: 1 }, { ...page, stack: 0.5 }],
      stacks: [{ name: "Alone", color: null, collapsed: false }, { name: "Pair", color: "red", collapsed: false }],
    });
    const restored = restoreTabSession(parseTabSession(raw)!);
    expect(restored.stacks.map((stack) => stack.name)).toEqual(["Pair"]);
    expect(restored.tabs.filter((tab) => tab.stackId)).toHaveLength(2);
  });

  it("ignores a damaged stack list and keeps the tabs", () => {
    const raw = JSON.stringify({
      version: 1,
      active: 0,
      tabs: [{ entries: [{ pathname: "/", search: "", hash: "" }], index: 0, title: null, parked: null, stack: 0 }],
      stacks: [null],
    });
    const session = parseTabSession(raw)!;
    expect(session.stacks).toBeUndefined();
    expect(session.tabs[0]?.stack).toBeUndefined();
  });

  it("round-trips through JSON into fresh tabs", () => {
    const raw = JSON.stringify(serializeTabSession({ tabs, activeId: "c", parked: {}, titles: { b: "lofi" }, playing: null, stacks: [] }));
    const restored = restoreTabSession(parseTabSession(raw)!);
    expect(restored.tabs.map((tab) => tab.entries.map((entry) => entry.pathname + entry.search))).toEqual([
      ["/", "/watch/p"],
      ["/search?q=lofi"],
      ["/watch/n"],
    ]);
    expect(restored.activeId).toBe(restored.tabs[2]?.id);
    const second = restored.tabs[1]!;
    expect(restored.titles[second.id]).toEqual({ key: second.entries[0]!.key, text: "lofi" });
    expect(new Set(restored.tabs.map((tab) => tab.id)).size).toBe(3);
  });

  it("rejects damaged values and drops broken tabs", () => {
    expect(parseTabSession(null)).toBeNull();
    expect(parseTabSession("null")).toBeNull();
    expect(parseTabSession("{not json")).toBeNull();
    expect(parseTabSession(JSON.stringify({ version: 2, active: 0, tabs: [] }))).toBeNull();
    const partly = parseTabSession(JSON.stringify({
      version: 1,
      active: 5,
      tabs: [
        { entries: [], index: 0 },
        { entries: [{ pathname: "feed" }], index: 0 },
        { entries: [{ pathname: "/feed", search: "", hash: "" }], index: 3 },
        { entries: [{ pathname: "/music", search: "", hash: "" }], index: 0, title: null, parked: null },
      ],
    }));
    expect(partly?.tabs).toHaveLength(1);
    expect(partly?.active).toBe(0);
  });
});

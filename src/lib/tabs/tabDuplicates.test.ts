import { describe, expect, it } from "vitest";
import { createEntry, type TabHistory } from "./tabHistory";
import { duplicateKeeper, duplicateTabGroups, planDuplicateClose, tabPageKey } from "./tabDuplicates";
import type { ParkedVideo } from "../../store/useTabsStore";

function tab(id: string, path: string): TabHistory {
  return { id, entries: [createEntry(path)], index: 0 };
}

const parked = { videoId: "abc", positionSeconds: 30, queue: [], currentIndex: 0, playlistContext: null } as ParkedVideo;

describe("tabPageKey", () => {
  it("ignores timestamps, share ids, the hash and the order of the query", () => {
    expect(tabPageKey(createEntry("/watch/abc?t=90"))).toBe("/watch/abc");
    expect(tabPageKey(createEntry("/watch/abc?start=5&si=xyz#comments"))).toBe("/watch/abc");
    expect(tabPageKey(createEntry("/search?type=video&q=lofi"))).toBe(tabPageKey(createEntry("/search?q=lofi&type=video")));
    expect(tabPageKey(createEntry("/playlists/"))).toBe("/playlists");
  });

  it("keeps different searches and a video apart from its Short", () => {
    expect(tabPageKey(createEntry("/search?q=lofi"))).not.toBe(tabPageKey(createEntry("/search?q=jazz")));
    expect(tabPageKey(createEntry("/watch/abc"))).not.toBe(tabPageKey(createEntry("/shorts/abc")));
  });

  it("compares only the page each tab is on now", () => {
    const back = { id: "b", entries: [createEntry("/watch/abc"), createEntry("/")], index: 1 };
    expect(duplicateTabGroups([tab("a", "/watch/abc"), back])).toEqual([]);
  });
});

describe("duplicateTabGroups", () => {
  it("groups tabs on the same page in tab order and leaves single pages out", () => {
    const tabs = [tab("a", "/watch/abc"), tab("b", "/"), tab("c", "/watch/abc?t=12"), tab("d", "/feed"), tab("e", "/")];
    expect(duplicateTabGroups(tabs).map((group) => group.map((item) => item.id))).toEqual([["a", "c"], ["b", "e"]]);
  });
});

describe("duplicateKeeper", () => {
  const group = [tab("a", "/watch/abc"), tab("b", "/watch/abc"), tab("c", "/watch/abc")];

  it("keeps the active tab, then the playing one, then one with a paused video, then the first", () => {
    expect(duplicateKeeper(group, { activeId: "c", playerTabId: "b", parked: { a: parked } }).id).toBe("c");
    expect(duplicateKeeper(group, { activeId: "x", playerTabId: "b", parked: { a: parked } }).id).toBe("b");
    expect(duplicateKeeper(group, { activeId: "x", playerTabId: null, parked: { c: parked } }).id).toBe("c");
    expect(duplicateKeeper(group, { activeId: "x", playerTabId: null, parked: {} }).id).toBe("a");
  });
});

describe("planDuplicateClose", () => {
  it("maps every extra copy to the tab that stays", () => {
    const tabs = [tab("a", "/"), tab("b", "/watch/abc"), tab("c", "/"), tab("d", "/watch/abc")];
    const { keeperOf } = planDuplicateClose(tabs, { activeId: "c", playerTabId: null, parked: {} });
    expect([...keeperOf]).toEqual([["a", "c"], ["d", "b"]]);
  });
});

import { describe, expect, it } from "vitest";
import { getString } from "../i18n/index";
import { createEntry, type TabHistory } from "./tabHistory";
import { resolveTabLabel } from "./tabLabel";
import type { ParkedVideo } from "../../store/useTabsStore";
import type { VideoSummary } from "../../types/video";

function tabAt(path: string): TabHistory {
  return { id: "tab-1", entries: [createEntry(path)], index: 0 };
}

function parkedWith(id: string, title: string): ParkedVideo {
  const video = { id, title } as VideoSummary;
  return { videoId: id, positionSeconds: 0, queue: [video], currentIndex: 0, playlistContext: null };
}

describe("resolveTabLabel", () => {
  it("uses the title filed for the page the tab is on", () => {
    const tab = tabAt("/watch/abc");
    const key = tab.entries[0]!.key;
    expect(resolveTabLabel(tab, { title: { key, text: "A video" } })).toBe("A video");
  });

  it("ignores a title filed for another page", () => {
    const tab = tabAt("/watch/abc");
    expect(resolveTabLabel(tab, { title: { key: "old", text: "Old page" } })).toBe(getString("tabs_untitled"));
  });

  it("names a video tab from the player, then from its parked video", () => {
    const tab = tabAt("/watch/abc");
    expect(resolveTabLabel(tab, { playerTitle: "Playing" })).toBe("Playing");
    expect(resolveTabLabel(tab, { parked: parkedWith("abc", "Parked") })).toBe("Parked");
    expect(resolveTabLabel(tab, { parked: parkedWith("other", "Other") })).toBe(getString("tabs_untitled"));
  });

  it("names a search tab after its query and a section after the section", () => {
    expect(resolveTabLabel(tabAt("/search?q=%20synthwave%20"), {})).toBe("synthwave");
    expect(resolveTabLabel(tabAt("/"), {})).toBe(getString("home"));
  });
});

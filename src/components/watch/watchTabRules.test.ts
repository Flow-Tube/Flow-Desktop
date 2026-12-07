import { describe, expect, it } from "vitest";

import { availableTabs, flagsFor, shownTab, tabFromFlags } from "./watchTabRules";

const off = flagsFor(null);

describe("watch tabs", () => {
  it("shows the tabs a video has, the playing session first", () => {
    expect(availableTabs({ queue: true, related: true, info: true, chat: false })).toEqual(["queue", "info", "related"]);
    expect(availableTabs({ related: true, comments: true, chapters: true, info: true })).toEqual(["info", "chapters", "comments", "related"]);
  });

  it("opens the last tab used when the video has it, else Related, else the first", () => {
    expect(shownTab(["info", "comments", "related"], "comments")).toBe("comments");
    expect(shownTab(["info", "comments", "related"], "chat")).toBe("related");
    expect(shownTab(["info", "comments", "related"], undefined)).toBe("related");
    expect(shownTab(["info", "comments"], "chat")).toBe("info");
    expect(shownTab([], "info")).toBeNull();
  });

  it("opens the tab of a player button that was turned on", () => {
    expect(tabFromFlags(off, { ...off, isChaptersPanelOpen: true }, "related", "related")).toBe("chapters");
    expect(tabFromFlags(flagsFor("related"), { ...off, isQueuePanelOpen: true }, "related", "related")).toBe("queue");
  });

  it("goes back when the open tab's button or close button turns it off", () => {
    expect(tabFromFlags(flagsFor("chat"), off, "chat", "comments")).toBe("comments");
  });

  it("ignores a flag going off for a tab that isn't open", () => {
    expect(tabFromFlags({ ...off, isLiveChatOpen: true }, off, "info", "related")).toBe("info");
  });

  it("marks only the open tab's panel as open", () => {
    expect(flagsFor("queue")).toEqual({ isChaptersPanelOpen: false, isLiveChatOpen: false, isQueuePanelOpen: true });
  });
});

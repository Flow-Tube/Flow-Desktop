import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { WatchTabs } from "./WatchTabs";
import { SETTINGS } from "../../lib/settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import { getString } from "../../lib/i18n/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let mounts: Record<string, number>;

function Panel({ name }: { name: string }) {
  return createElement("div", { "data-panel": name }, name);
}

/** Counts its mounts: a remount would count again. */
function Counted({ name }: { name: string }) {
  const ref = (node: HTMLDivElement | null) => {
    if (node && !node.dataset.seen) {
      node.dataset.seen = "1";
      mounts[name] = (mounts[name] ?? 0) + 1;
    }
  };
  return createElement("div", { ref, "data-panel": name }, name);
}

const panels = (withChapters = true) => ({
  info: createElement(Panel, { name: "info" }),
  comments: createElement(Counted, { name: "comments" }),
  related: createElement(Panel, { name: "related" }),
  ...(withChapters ? { chapters: createElement(Panel, { name: "chapters" }) } : {}),
});

const render = (videoId = "vid00000001", withChapters = true) =>
  act(() => root.render(createElement(WatchTabs, { videoId, panels: panels(withChapters) })));
const tab = (label: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((button) => button.textContent === label)!;
const shown = () => Array.from(host.querySelectorAll<HTMLElement>('[role="tabpanel"]')).filter((panel) => !panel.hidden).map((panel) => panel.textContent);

describe("WatchTabs", () => {
  beforeEach(() => {
    mounts = {};
    useAppSettingsStore.setState({ values: { ...useAppSettingsStore.getState().values, [SETTINGS.WATCH_TAB]: "related" } });
    usePlayerStore.setState({ isChaptersPanelOpen: false, isQueuePanelOpen: false, isLiveChatOpen: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("opens on the last tab used, with only the tabs the video has", () => {
    render("vid00000001", false);
    expect(Array.from(host.querySelectorAll('[role="tab"]')).map((button) => button.textContent)).toEqual([
      getString("watch_tab_info"),
      getString("watch_comments"),
      getString("watch_tab_related"),
    ]);
    expect(shown()).toEqual(["related"]);
    expect(host.querySelector('[data-panel="comments"]')).toBeNull();
  });

  it("keeps comments mounted after they were opened, so switching back doesn't load them again", () => {
    render();
    act(() => tab(getString("watch_comments")).click());
    act(() => tab(getString("watch_tab_related")).click());
    act(() => tab(getString("watch_comments")).click());
    expect(shown()).toEqual(["comments"]);
    expect(mounts.comments).toBe(1);
  });

  it("opens the chapters tab from the player's button and goes back when it is turned off", () => {
    render();
    act(() => usePlayerStore.setState({ isChaptersPanelOpen: true }));
    expect(shown()).toEqual(["chapters"]);
    act(() => usePlayerStore.setState({ isChaptersPanelOpen: false }));
    expect(shown()).toEqual(["related"]);
  });

  it("marks the player's panels closed while another tab is open", () => {
    render();
    expect(usePlayerStore.getState().isLiveChatOpen).toBe(false);
    act(() => tab(getString("watch_tab_chapters")).click());
    expect(usePlayerStore.getState().isChaptersPanelOpen).toBe(true);
  });

  it("remembers the tab picked for the next video", () => {
    render();
    act(() => tab(getString("watch_tab_info")).click());
    expect(useAppSettingsStore.getState().values[SETTINGS.WATCH_TAB]).toBe("info");
  });
});

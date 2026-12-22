import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Sidebar } from "./Sidebar";
import { SETTINGS } from "../../lib/settings/schema";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useSubscriptionStore } from "../../store/useSubscriptionStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function renderSidebar(showShorts: boolean, showMusic = true) {
  useAppSettingsStore.setState({
    values: {
      ...useAppSettingsStore.getState().values,
      [SETTINGS.SHORTS_CONTENT_ENABLED]: String(showShorts),
      [SETTINGS.MUSIC_CONTENT_ENABLED]: String(showMusic),
    },
  });
  act(() => {
    root.render(createElement(MemoryRouter, null, createElement(Sidebar, { mode: "overlay" })));
  });
  return Array.from(host.querySelectorAll("a")).map((link) => link.getAttribute("href"));
}

describe("Sidebar", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("links to Saved Shorts only while Shorts show", () => {
    expect(renderSidebar(true)).toContain("/saved-shorts");
    expect(renderSidebar(false)).not.toContain("/saved-shorts");
  });

  it("links to Music and Albums only while Show Music is on", () => {
    expect(renderSidebar(true, true)).toEqual(expect.arrayContaining(["/music", "/albums"]));
    const links = renderSidebar(true, false);
    expect(links).not.toContain("/music");
    expect(links).not.toContain("/albums");
  });

  it("lists the groups as a tree once its setting is on, and picks one", () => {
    useSubscriptionStore.setState({
      subscriptionGroupsLoaded: true,
      subscriptionGroups: [
        { name: "Science", channelIds: [], sortOrder: 0 },
        { name: "Physics", channelIds: [], sortOrder: 1, parent: "Science" },
      ],
    });
    renderSidebar(true);
    expect(host.textContent).not.toContain("Science");

    act(() => useAppSettingsStore.setState({ values: { ...useAppSettingsStore.getState().values, [SETTINGS.SUBS_SIDEBAR_GROUPS]: "true" } }));
    expect(host.textContent).toContain("Science");
    expect(host.textContent).not.toContain("Physics");

    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Show what is in Science"]')!.click());
    const physics = [...host.querySelectorAll("a")].find((link) => link.textContent === "Physics")!;
    act(() => physics.click());
    expect(useAppSettingsStore.getState().values[SETTINGS.SUBS_SELECTED_GROUP]).toBe("Physics");
  });

  it("moves grouped channels into their folders and keeps pins in the list", () => {
    const channel = (id: string) => ({ id, name: `Channel ${id}`, avatarUrl: "https://yt3.ggpht.com/a" });
    useSubscriptionStore.setState({
      subscriptions: [channel("a"), channel("b"), channel("c")],
      subscriptionGroupsLoaded: true,
      subscriptionGroups: [{ name: "Tech", channelIds: ["b", "c"], sortOrder: 0 }],
    });
    useAppSettingsStore.setState({
      values: { ...useAppSettingsStore.getState().values, [SETTINGS.SUBS_SIDEBAR_GROUPS]: "false", [SETTINGS.SUBS_PINNED_CHANNELS]: "" },
    });
    const channelLinks = () => [...host.querySelectorAll("a")].map((link) => link.textContent).filter((text) => text?.startsWith("Channel"));

    renderSidebar(true);
    expect(channelLinks()).toEqual(["Channel a", "Channel b", "Channel c"]);

    act(() => useAppSettingsStore.setState({
      values: { ...useAppSettingsStore.getState().values, [SETTINGS.SUBS_SIDEBAR_GROUPS]: "true", [SETTINGS.SUBS_PINNED_CHANNELS]: "c" },
    }));
    expect(channelLinks()).toEqual(["Channel c", "Channel a"]);

    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Show what is in Tech"]')!.click());
    expect(channelLinks()).toEqual(["Channel c", "Channel b", "Channel c", "Channel a"]);

    act(() => useAppSettingsStore.setState({ values: { ...useAppSettingsStore.getState().values, [SETTINGS.SUBS_ORGANIZE_MODE]: "tags" } }));
    expect(channelLinks()).toEqual(["Channel c", "Channel a", "Channel b"]);
    act(() => useAppSettingsStore.setState({ values: { ...useAppSettingsStore.getState().values, [SETTINGS.SUBS_ORGANIZE_MODE]: "groups" } }));
  });

  it("lists the saved feeds shown in the rail while tags show, and opens one", () => {
    const quiet = { any: [{ kind: "tag", name: "Physics" }], all: [], none: [] };
    useAppSettingsStore.setState({
      values: {
        ...useAppSettingsStore.getState().values,
        [SETTINGS.SUBS_ORGANIZE_MODE]: "groups",
        [SETTINGS.SUBS_TAG_FILTER]: "",
        [SETTINGS.SUBS_SELECTED_GROUP]: "Science",
        [SETTINGS.SUBS_SAVED_FEEDS]: JSON.stringify([
          { name: "Quiet", filter: quiet, pinned: true },
          { name: "Hidden", filter: quiet, pinned: false },
        ]),
      },
    });
    renderSidebar(true);
    const feedLink = () => [...host.querySelectorAll("a")].find((link) => link.textContent === "Quiet");
    expect(feedLink()).toBeUndefined();

    act(() => useAppSettingsStore.setState({ values: { ...useAppSettingsStore.getState().values, [SETTINGS.SUBS_ORGANIZE_MODE]: "tags" } }));
    expect(host.textContent).not.toContain("Hidden");
    act(() => feedLink()!.click());
    const values = useAppSettingsStore.getState().values;
    expect(JSON.parse(values[SETTINGS.SUBS_TAG_FILTER]!)).toEqual(quiet);
    expect(values[SETTINGS.SUBS_SELECTED_GROUP]).toBe("");
  });
});

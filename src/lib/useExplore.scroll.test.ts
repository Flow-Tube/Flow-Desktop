// @vitest-environment jsdom
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExplorePage, ExploreTab } from "../types/video";

vi.mock("./api/youtube", () => ({
  getExploreDestination: async (): Promise<ExplorePage> => ({ title: "News", tabs: [], shelves: [{ title: "Top", videos: [] }] }),
  getExplorePage: async (): Promise<ExplorePage> => ({ title: "Tab", tabs: [], shelves: [{ title: "Top", videos: [] }] }),
  getExploreGrid: async () => ({ videos: [], continuation: null }),
}));
vi.mock("./usePreference", async () => {
  const { useState } = await import("react");
  return {
    usePreference: (_key: string, fallback: string) => useState(fallback),
    useBoolPref: (_key: string, fallback: boolean) => useState(fallback),
  };
});

const { useExplore } = await import("./useExplore");
const { ScrollContainerContext } = await import("./useScrollContainer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sports: ExploreTab = { title: "Sports", target: { browseId: "FEnews_destination", params: "sports" }, selected: false };

let explore: ReturnType<typeof useExplore>;
let root: Root;
const scroller = createRef<HTMLElement>();
function Probe() {
  explore = useExplore("news");
  return null;
}

beforeEach(async () => {
  (scroller as { current: HTMLElement | null }).current = document.createElement("main");
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(createElement(ScrollContainerContext.Provider, { value: scroller }, createElement(Probe))),
  );
});
afterEach(() => act(async () => root.unmount()));

const scrolledDown = () => {
  scroller.current!.scrollTop = 4000;
};

describe("useExplore with the pinned category bar", () => {
  it("opens a new destination, tab or country at the top of the page", async () => {
    scrolledDown();
    await act(async () => explore.selectDestination("sports"));
    expect(scroller.current!.scrollTop).toBe(0);

    scrolledDown();
    await act(async () => explore.selectTab(sports));
    expect(scroller.current!.scrollTop).toBe(0);

    scrolledDown();
    await act(async () => explore.setRegion("JP"));
    expect(scroller.current!.scrollTop).toBe(0);
  });

  it("opens See all and goes back from it at the top", async () => {
    scrolledDown();
    await act(async () => explore.openSeeAll({ title: "Top", videos: [], more: sports.target }));
    expect(explore.seeAll).not.toBeNull();
    expect(scroller.current!.scrollTop).toBe(0);

    scrolledDown();
    await act(async () => explore.closeSeeAll());
    expect(explore.seeAll).toBeNull();
    expect(scroller.current!.scrollTop).toBe(0);
  });
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExplorePage, PlaylistSummary } from "../types/video";

const shows = (prefix: string, count: number): PlaylistSummary[] =>
  Array.from({ length: count }, (_, index) => ({
    type: "playlist",
    id: `PL${prefix}${index}`,
    title: `${prefix} show ${index}`,
    videoCountText: "12 episodes",
  }));

// The Podcasts landing's shape: shows in titled sections, only Popular podcasts with a See all.
const podcasts: ExplorePage = {
  title: "Podcasts",
  tabs: [],
  shelves: [
    { title: "New shows", videos: [], playlists: shows("new", 13) },
    {
      title: "Popular podcasts",
      videos: [],
      playlists: shows("popular", 10),
      more: { browseId: "FEpodcasts_destination", params: "qgcCCAI%3D" },
    },
  ],
};

vi.mock("../lib/api/youtube", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api/youtube")>()),
  getExploreDestination: async () => podcasts,
  getExplorePage: async () => podcasts,
  getExploreGrid: async () => ({ videos: [], playlists: shows("grid", 30), continuation: null }),
}));

const { default: ExploreCategories } = await import("./ExploreCategories");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;

beforeEach(async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/explore?d=podcasts"] },
        createElement(ExploreCategories, { onPlay: () => {}, onAddToQueue: () => {} }),
      ),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const section = (title: string) =>
  [...container.querySelectorAll("section")].find((node) => node.querySelector("h2")?.textContent === title);
const cards = (node: Element | undefined) => node?.querySelectorAll("h3").length ?? 0;
const button = (node: Element | undefined, label: string) =>
  [...(node?.querySelectorAll("button") ?? [])].find((candidate) => candidate.textContent?.trim() === label);

describe("ExploreCategories on Podcasts", () => {
  it("shows every section, folding one without a See all behind Show more", async () => {
    const titles = [...container.querySelectorAll("section h2")].map((heading) => heading.textContent);
    expect(titles).toEqual(["New shows", "Popular podcasts"]);

    const newShows = section("New shows");
    expect(cards(newShows)).toBe(8);
    await act(async () => button(newShows, "Show more")?.click());
    expect(cards(section("New shows"))).toBe(13);
    await act(async () => button(section("New shows"), "Show less")?.click());
    expect(cards(section("New shows"))).toBe(8);

    // A section with a See all opens its grid instead of unfolding.
    expect(button(section("Popular podcasts"), "Show more")).toBeUndefined();
    expect(button(section("Popular podcasts"), "See all")).toBeDefined();
  });

  it("lists the shows of a See all grid", async () => {
    await act(async () => button(section("Popular podcasts"), "See all")?.click());
    const grid = section("Popular podcasts");
    expect(cards(grid)).toBe(30);
    expect(grid?.textContent).toContain("grid show 29");
  });
});

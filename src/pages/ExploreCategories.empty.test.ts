// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExplorePage } from "../types/video";

// What YouTube sends where it does not offer a page: 200 with no contents (#968).
const empty: ExplorePage = { title: null, tabs: [], shelves: [] };

vi.mock("../lib/api/youtube", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api/youtube")>()),
  getExploreDestination: async () => empty,
  getExplorePage: async () => empty,
  getExploreGrid: async () => ({ videos: [], continuation: null }),
}));

const { default: ExploreCategories } = await import("./ExploreCategories");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const open = (destination: string) =>
  act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [`/explore?d=${destination}`] },
        createElement(ExploreCategories, { onPlay: () => {}, onAddToQueue: () => {} }),
      ),
    ),
  );
const retryButton = () => [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Retry");

describe("ExploreCategories when YouTube sends nothing", () => {
  it.each([
    ["podcasts", "Podcasts"],
    ["shopping", "Shopping"],
    ["courses", "Courses"],
  ])("says %s is not offered in the country, with nothing to retry", async (destination, label) => {
    await open(destination);
    expect(container.querySelector("h2")?.textContent).toBe(`${label} isn't available in your country`);
    expect(container.textContent).toContain("YouTube only offers this page in some countries.");
    expect(retryButton()).toBeUndefined();
  });

  it.each(["live", "originals"])("keeps the plain empty state and Retry for %s", async (destination) => {
    await open(destination);
    expect(container.querySelector("h2")?.textContent).toBe("No videos found for this category.");
    expect(retryButton()).toBeDefined();
  });

  it("lists Podcasts, Shopping, Originals and Courses among the categories", async () => {
    await open("live");
    const labels = [...container.querySelectorAll(".sticky button")].map((button) => button.textContent?.trim());
    expect(labels).toEqual(expect.arrayContaining(["Podcasts", "Shopping", "Originals", "Courses"]));
  });
});

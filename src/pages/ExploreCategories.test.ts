// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExplorePage } from "../types/video";

const news: ExplorePage = {
  title: "News",
  tabs: [
    { title: "Top stories", target: { browseId: "FEnews_destination", params: "top" }, selected: true },
    { title: "Sports", target: { browseId: "FEnews_destination", params: "sports" }, selected: false },
  ],
  shelves: [{ title: "Top", videos: [] }],
};

vi.mock("../lib/api/youtube", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api/youtube")>()),
  getExploreDestination: async () => news,
  getExplorePage: async () => news,
  getExploreGrid: async () => ({ videos: [], continuation: null }),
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
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/explore?d=news"] },
        createElement(ExploreCategories, { onPlay: () => {}, onAddToQueue: () => {} }),
      ),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const chip = (label: string) =>
  [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === label);

describe("ExploreCategories", () => {
  it("pins the categories and the destination's tabs in one bar (#962)", () => {
    const bar = chip("Live")?.closest(".sticky");
    expect(bar).toBeTruthy();
    expect(bar?.contains(chip("Sports") ?? null)).toBe(true);
    expect(bar?.querySelector("h1")).toBeNull();
  });

  it("leaves scrolling to the app's scroller, so the bar has something to pin to", () => {
    expect(container.querySelector(".overflow-y-auto")).toBeNull();
    expect(container.querySelector("main")).toBeNull();
  });
});

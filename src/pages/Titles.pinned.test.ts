// @vitest-environment jsdom
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScrollContainerContext } from "../lib/useScrollContainer";
import { useMediaSourcesStore } from "../store/useMediaSourcesStore";
import { useTitlesStore } from "../store/useTitlesStore";

vi.mock("../components/titles/hero/TitlesHero", () => ({ TitlesHero: () => null }));
vi.mock("../components/titles/ContinueWatchingShelf", () => ({ ContinueWatchingShelf: () => null }));
vi.mock("../components/titles/BrandsShelf", () => ({ BrandsShelf: () => null }));
vi.mock("../components/titles/AnimeRows", () => ({ AnimeRows: () => null }));
vi.mock("../components/titles/SourceRows", () => ({ SourceRows: () => null }));
vi.mock("../components/titles/BrowseSection", async () => {
  const { createElement: h } = await import("react");
  return {
    BrowseSection: ({ id }: { id: string }) => h("section", { id }),
    ForYouSection: () => null,
  };
});
vi.mock("../lib/titles/useTitlesKeyStatus", () => ({ useTitlesKeyStatus: () => true }));
vi.mock("../lib/titles/useTitles", () => ({ useForYouRows: () => ({ data: [] }) }));

const { default: Titles } = await import("./Titles");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;
const scroller = createRef<HTMLElement>();

beforeEach(async () => {
  useTitlesStore.setState({ loadLibrary: async () => {} });
  useMediaSourcesStore.setState({ load: async () => {} });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          "main",
          { ref: scroller },
          createElement(ScrollContainerContext.Provider, { value: scroller }, createElement(Titles)),
        ),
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

describe("Movies & TV jump bar", () => {
  it("pins to the page's scroller, with nothing that scrolls in between (#1118)", () => {
    const bar = chip("Movies")?.closest(".sticky");
    expect(bar).toBeTruthy();
    for (let node = bar?.parentElement; node && node !== scroller.current; node = node.parentElement) {
      expect(node.className).not.toContain("overflow-y-auto");
    }
  });

  it("still jumps to a section", async () => {
    const jump = vi.fn();
    const section = container.querySelector<HTMLElement>("#titles-movies")!;
    section.scrollIntoView = jump;
    await act(async () => chip("Movies")?.click());
    expect(jump).toHaveBeenCalledOnce();
  });
});

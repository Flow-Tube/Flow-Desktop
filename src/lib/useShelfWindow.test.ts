// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { SHELF_CHUNK, useShelfWindow } from "./useShelfWindow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ShelfWindow = ReturnType<typeof useShelfWindow>;

function mount(total: number, atLeast = 0) {
  let latest!: ShelfWindow;
  const Reader = (props: { total: number; atLeast: number }) => {
    latest = useShelfWindow(props.total, props.atLeast);
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Reader, { total, atLeast })));
  return {
    get: () => latest,
    rerender: (nextTotal: number, nextAtLeast = 0) =>
      act(() => root.render(createElement(Reader, { total: nextTotal, atLeast: nextAtLeast }))),
  };
}

describe("useShelfWindow", () => {
  it("opens a long shelf on its first cards and adds more each time the end comes near", () => {
    const shelf = mount(604);
    expect(shelf.get().count).toBe(SHELF_CHUNK);
    act(() => shelf.get().onNearEnd());
    expect(shelf.get().count).toBe(SHELF_CHUNK * 2);
  });

  it("never shows more than the shelf holds, and stops growing there", () => {
    const shelf = mount(30);
    expect(shelf.get().count).toBe(SHELF_CHUNK);
    act(() => shelf.get().onNearEnd());
    expect(shelf.get().count).toBe(30);
    act(() => shelf.get().onNearEnd());
    act(() => shelf.get().onNearEnd());
    expect(shelf.get().count).toBe(30);
    expect(mount(5).get().count).toBe(5);
  });

  it("keeps an item further along rendered, such as the picked channel", () => {
    const shelf = mount(250, 151);
    expect(shelf.get().count).toBe(151);
    shelf.rerender(250, 0);
    expect(shelf.get().count).toBe(SHELF_CHUNK);
  });

  it("follows a shelf that gains items after it was opened", () => {
    const shelf = mount(10);
    expect(shelf.get().count).toBe(10);
    shelf.rerender(100);
    expect(shelf.get().count).toBe(SHELF_CHUNK);
    act(() => shelf.get().onNearEnd());
    expect(shelf.get().count).toBe(SHELF_CHUNK * 2);
  });
});

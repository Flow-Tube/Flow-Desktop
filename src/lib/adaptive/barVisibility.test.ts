// @vitest-environment jsdom
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS } from "../settings/schema";
import { HIDE_AFTER_PX, nextBarHidden, revealBar, STOPPED_AFTER_MS, useBarHidden, useReportBarVisibility } from "./barVisibility";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("bottom bar scroll rule", () => {
  it("stays put until the page has travelled down a long way", () => {
    expect(nextBarHidden(false, 130, 120, 10)).toEqual({ hidden: false, travelled: 130 });
    expect(nextBarHidden(false, 900, 20, HIDE_AFTER_PX - 10).hidden).toBe(true);
  });
  it("comes back on the first scroll up", () => {
    expect(nextBarHidden(true, 500, -10, 0).hidden).toBe(false);
  });
  it("is always showing at the top of the page", () => {
    expect(nextBarHidden(true, 0, -50, 0)).toEqual({ hidden: false, travelled: 0 });
  });
  it("restarts the count when the direction changes", () => {
    expect(nextBarHidden(true, 400, -4, 20)).toEqual({ hidden: true, travelled: -4 });
  });
});

describe("the bar over a scrolling page", () => {
  let root: Root;
  let page: HTMLElement;
  let hidden = false;

  function Page() {
    const ref = useRef<HTMLDivElement>(null);
    useReportBarVisibility(ref, true);
    hidden = useBarHidden();
    return createElement("div", { ref });
  }
  const scrollBy = (px: number) =>
    act(() => {
      page.scrollTop += px;
      page.dispatchEvent(new Event("scroll"));
    });
  const touch = () => page.dispatchEvent(new Event("touchmove"));
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  beforeEach(() => {
    vi.useFakeTimers();
    useAppSettingsStore.setState({ values: { [SETTINGS.HIDE_NAV_ON_SCROLL]: "true" } });
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root.render(createElement(Page)));
    page = host.firstElementChild as HTMLElement;
    Object.defineProperty(page, "scrollHeight", { value: 20_000 });
    Object.defineProperty(page, "clientHeight", { value: 700 });
    act(() => revealBar());
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it("leaves during a long scroll down and is back once it stops", () => {
    touch();
    for (let i = 0; i < 6; i += 1) scrollBy(100);
    expect(hidden).toBe(true);
    wait(STOPPED_AFTER_MS - 50);
    expect(hidden).toBe(true);
    scrollBy(100);
    wait(STOPPED_AFTER_MS - 50);
    expect(hidden).toBe(true);
    wait(60);
    expect(hidden).toBe(false);
  });

  it("doesn't add up short scrolls with pauses between them", () => {
    touch();
    for (let i = 0; i < 6; i += 1) {
      scrollBy(200);
      wait(STOPPED_AFTER_MS + 10);
    }
    expect(hidden).toBe(false);
  });

  it("stays when coming back to a page puts it where it was, however late", () => {
    touch();
    act(() => revealBar());
    scrollBy(4_000);
    wait(2_000);
    scrollBy(900);
    expect(hidden).toBe(false);
    touch();
    for (let i = 0; i < 6; i += 1) scrollBy(100);
    expect(hidden).toBe(true);
  });

  it("stays fixed on scroll when hide_nav_on_scroll is off, and reveals immediately when toggled off", () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.HIDE_NAV_ON_SCROLL]: "false" } });
    touch();
    for (let i = 0; i < 10; i += 1) scrollBy(150);
    expect(hidden).toBe(false);

    // Re-enable hiding, scroll to hide, then turn hiding off and verify immediate reveal.
    useAppSettingsStore.setState({ values: { [SETTINGS.HIDE_NAV_ON_SCROLL]: "true" } });
    for (let i = 0; i < 6; i += 1) scrollBy(100);
    expect(hidden).toBe(true);

    act(() => {
      useAppSettingsStore.setState({ values: { [SETTINGS.HIDE_NAV_ON_SCROLL]: "false" } });
    });
    expect(hidden).toBe(false);
  });
});

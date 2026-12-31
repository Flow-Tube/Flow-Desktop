import { describe, expect, it } from "vitest";
import { isLastVisibleBottomTab, visibleBottomTabIds, type BottomTabFlags } from "./navTabVisibility";

const ALL_ON: BottomTabFlags = {
  home: true,
  music: true,
  subscriptions: true,
  library: true,
};

describe("navTabVisibility", () => {
  it("returns all enabled tabs in order", () => {
    expect(visibleBottomTabIds(ALL_ON)).toEqual(["home", "music", "subscriptions", "library"]);
    expect(visibleBottomTabIds({ ...ALL_ON, shorts: true })).toEqual(["home", "shorts", "music", "subscriptions", "library"]);
    expect(visibleBottomTabIds({ ...ALL_ON, music: false, subscriptions: false })).toEqual(["home", "library"]);
    expect(visibleBottomTabIds({ ...ALL_ON, home: false })).toEqual(["music", "subscriptions", "library"]);
  });

  it("falls back to home if every tab is disabled", () => {
    expect(visibleBottomTabIds({ home: false, shorts: false, music: false, subscriptions: false, library: false })).toEqual(["home"]);
  });

  it("identifies the last remaining visible tab", () => {
    expect(isLastVisibleBottomTab(ALL_ON, "home")).toBe(false);
    const onlySubs: BottomTabFlags = { home: false, shorts: false, music: false, subscriptions: true, library: false };
    expect(isLastVisibleBottomTab(onlySubs, "subscriptions")).toBe(true);
    expect(isLastVisibleBottomTab(onlySubs, "home")).toBe(false);
    expect(isLastVisibleBottomTab(onlySubs, "shorts")).toBe(false);
    expect(isLastVisibleBottomTab(onlySubs, "music")).toBe(false);
    expect(isLastVisibleBottomTab(onlySubs, "library")).toBe(false);
    const onlyShorts: BottomTabFlags = { home: false, shorts: true, music: false, subscriptions: false, library: false };
    expect(isLastVisibleBottomTab(onlyShorts, "shorts")).toBe(true);
    expect(isLastVisibleBottomTab({ ...onlyShorts, home: true }, "shorts")).toBe(false);
  });
});

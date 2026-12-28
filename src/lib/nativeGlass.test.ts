import { afterEach, describe, expect, it } from "vitest";
import { BOTTOM_INSET_VAR } from "./bottomChrome";
import { adaptiveMiniBounds } from "./adaptive/miniPlayerCorner";
import {
  applyNativeMiniPlayerMetrics,
  applyNativeMiniPlayerSpace,
  applyNativeTabBarMetrics,
  applyNativeTopBarMetrics,
  buildNativeTabItems,
  isDetailRoute,
  MORE_TAB_ID,
  NATIVE_APP_SAFE_TOP_VAR,
  NATIVE_MINI_PLAYER_BOTTOM_VAR,
  NATIVE_TAB_BAR_HEIGHT_VAR,
  NATIVE_TOP_BAR_HEIGHT_VAR,
  readCssPxVar,
  readDomThemeAppearance,
  resetNativeMiniPlayerMetricsSeq,
  resolveTopBarTitle,
} from "./nativeGlass";

describe("nativeGlass", () => {
  afterEach(() => {
    resetNativeMiniPlayerMetricsSeq();
    applyNativeTabBarMetrics(null, false);
    applyNativeTopBarMetrics(null, false);
    applyNativeMiniPlayerSpace(0);
    document.documentElement.removeAttribute("data-theme-variant");
    document.documentElement.removeAttribute("data-navigation");
    document.documentElement.style.removeProperty("--color-primary-val");
  });

  it("maps Flow tabs to SF Symbols and appends More when overflow exists", () => {
    const items = buildNativeTabItems(
      [
        { id: "home", label: "Home" },
        { id: "shorts", label: "Shorts" },
        { id: "music", label: "Music" },
        { id: "subscriptions", label: "Subs" },
      ],
      true,
      "More",
    );

    expect(items).toHaveLength(5);
    expect(items[0]).toEqual({
      id: "home",
      label: "Home",
      icon: "house",
      selectedIcon: "house.fill",
      showLabel: true,
    });
    expect(items[4]).toEqual({
      id: MORE_TAB_ID,
      label: "More",
      icon: "ellipsis",
      selectedIcon: "ellipsis",
      showLabel: true,
    });
  });

  it("omits More when there is no overflow", () => {
    const items = buildNativeTabItems([{ id: "home", label: "Home" }], false, "More", false);
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe("home");
    // The bar draws no name, but VoiceOver still gets it.
    expect(items[0]).toMatchObject({ label: "Home", showLabel: false });
  });

  it("reads theme polarity and accent hex from documentElement", () => {
    document.documentElement.setAttribute("data-theme-variant", "light");
    document.documentElement.style.setProperty("--color-primary-val", "#ff3b30");
    expect(readDomThemeAppearance()).toEqual({ dark: false, accentHex: "#ff3b30" });

    document.documentElement.setAttribute("data-theme-variant", "amoled");
    document.documentElement.style.setProperty("--color-primary-val", "not-a-hex");
    expect(readDomThemeAppearance()).toEqual({ dark: true, accentHex: null });
  });

  it("publishes and clears --ios-tabbar-height and --app-bottom-inset", () => {
    applyNativeTabBarMetrics({ height: 96, safeBottom: 34, liquidGlass: true }, true);
    expect(document.documentElement.style.getPropertyValue(NATIVE_TAB_BAR_HEIGHT_VAR)).toBe("96px");
    expect(document.documentElement.style.getPropertyValue(BOTTOM_INSET_VAR)).toBe("112px");

    applyNativeTabBarMetrics({ height: 96, safeBottom: 34, liquidGlass: true }, false);
    expect(document.documentElement.style.getPropertyValue(NATIVE_TAB_BAR_HEIGHT_VAR)).toBe("");
    expect(document.documentElement.style.getPropertyValue(BOTTOM_INSET_VAR)).toBe("0px");
  });

  it("publishes and clears --ios-topbar-height and --ios-app-safe-top", () => {
    applyNativeTopBarMetrics({ height: 110, safeTop: 54 }, true);
    expect(readCssPxVar(NATIVE_TOP_BAR_HEIGHT_VAR)).toBe(110);
    expect(document.documentElement.style.getPropertyValue(NATIVE_APP_SAFE_TOP_VAR)).toBe("0px");

    applyNativeTopBarMetrics(null, false);
    expect(readCssPxVar(NATIVE_TOP_BAR_HEIGHT_VAR)).toBe(0);
    expect(document.documentElement.style.getPropertyValue(NATIVE_APP_SAFE_TOP_VAR)).toBe("");
  });

  it("keeps the taller bottom bar when both tab bar and music mini player are active", () => {
    applyNativeTabBarMetrics({ height: 96, safeBottom: 34, liquidGlass: true }, true);
    applyNativeMiniPlayerSpace(160);
    expect(document.documentElement.style.getPropertyValue(NATIVE_MINI_PLAYER_BOTTOM_VAR)).toBe("160px");
    expect(document.documentElement.style.getPropertyValue(BOTTOM_INSET_VAR)).toBe("176px");

    // Closing the mini player falls back cleanly to the tab bar's reservation.
    applyNativeMiniPlayerSpace(0);
    expect(document.documentElement.style.getPropertyValue(NATIVE_MINI_PLAYER_BOTTOM_VAR)).toBe("");
    expect(document.documentElement.style.getPropertyValue(BOTTOM_INSET_VAR)).toBe("112px");
  });

  it("positions the floating video mini player clear of native top bar and music mini player", () => {
    document.documentElement.dataset.navigation = "bar";
    applyNativeTopBarMetrics({ height: 108, safeTop: 50 }, true);
    applyNativeTabBarMetrics({ height: 96, safeBottom: 34, liquidGlass: true }, true);
    applyNativeMiniPlayerSpace(160);

    const bounds = adaptiveMiniBounds(390, 844, 212, 119);
    expect(bounds.minY).toBe(108 + 8);
    expect(bounds.maxY).toBe(844 - 119 - 160 - 8);

    // When the tab bar hides (e.g. entering Settings), updated mini-player metrics lower both CSS vars and PiP bounds.
    applyNativeTabBarMetrics({ height: 96, safeBottom: 34, liquidGlass: true }, false);
    applyNativeMiniPlayerSpace(100);
    expect(document.documentElement.style.getPropertyValue(NATIVE_MINI_PLAYER_BOTTOM_VAR)).toBe("100px");
    expect(document.documentElement.style.getPropertyValue(BOTTOM_INSET_VAR)).toBe("116px");
    expect(adaptiveMiniBounds(390, 844, 212, 119).maxY).toBe(844 - 119 - 100 - 8);
  });

  it("ignores stale out-of-order mini-player metrics and lets mini-player height override retained tab bar height", () => {
    applyNativeTabBarMetrics({ height: 96, safeBottom: 0, liquidGlass: true }, true);

    // Tab bar scrolled away: sync_with_tab_bar emits lowered height with seq 2 before an earlier
    // update_music_mini_player invoke resolves with stale pre-hide height (seq 1).
    expect(applyNativeMiniPlayerMetrics(66, 2)).toBe(true);
    expect(applyNativeMiniPlayerMetrics(162, 1)).toBe(false);
    expect(document.documentElement.style.getPropertyValue(NATIVE_MINI_PLAYER_BOTTOM_VAR)).toBe("66px");
    // Even though --ios-tabbar-height stays 96px while scrolled away, PiP uses the active mini-player's 66px.
    expect(adaptiveMiniBounds(390, 844, 212, 119).maxY).toBe(844 - 119 - 66 - 8);

    // Newer seq when the tab bar returns restores the taller offset cleanly.
    expect(applyNativeMiniPlayerMetrics(162, 3)).toBe(true);
    expect(document.documentElement.style.getPropertyValue(NATIVE_MINI_PLAYER_BOTTOM_VAR)).toBe("162px");
  });

  it("distinguishes root tab routes from detail routes and resolves concise titles", () => {
    expect(isDetailRoute("/")).toBe(false);
    expect(isDetailRoute("/subscriptions")).toBe(false);
    expect(isDetailRoute("/library")).toBe(false);
    expect(isDetailRoute("/watch/dQw4w9WgXcQ")).toBe(true);
    expect(isDetailRoute("/settings")).toBe(true);
    expect(isDetailRoute("/channel/UC123")).toBe(true);

    const labels = {
      home: "Flow",
      shorts: "Shorts",
      music: "Music",
      subscriptions: "Subscriptions",
      library: "Library",
      explore: "Explore",
      settings: "Settings",
      search: "Search",
      history: "History",
      downloads: "Downloads",
      sync: "Sync",
    };
    expect(resolveTopBarTitle("/", labels)).toBe("Flow");
    expect(resolveTopBarTitle("/settings", labels)).toBe("Settings");
    expect(resolveTopBarTitle("/watch/abc", labels)).toBe("");
    expect(resolveTopBarTitle("/channel/UC123", labels)).toBe("");
  });
});

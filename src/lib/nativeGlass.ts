import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { platform } from "@tauri-apps/plugin-os";
import { releaseBottomSpace, reserveBottomSpace } from "./bottomChrome";
import { runningPageShift } from "./settingsTransition";
import { BAR_ACCENT_VAR } from "./useBarColours";

export const NATIVE_TAB_BAR_HEIGHT_VAR = "--ios-tabbar-height";
export const NATIVE_SAFE_BOTTOM_VAR = "--ios-safe-bottom";
export const NATIVE_TOP_BAR_HEIGHT_VAR = "--ios-topbar-height";
export const NATIVE_APP_SAFE_TOP_VAR = "--ios-app-safe-top";
export const NATIVE_MINI_PLAYER_BOTTOM_VAR = "--ios-mini-player-height";
export const NATIVE_KEYBOARD_HEIGHT_VAR = "--ios-keyboard-height";
export const MORE_TAB_ID = "__more__";

const TAB_SELECTED_EVENT = "ios-glass-tab-selected";
const TOPBAR_ACTION_EVENT = "ios-glass-topbar-action";
const SEARCH_CHANGED_EVENT = "ios-glass-search-changed";
const SEARCH_SUBMITTED_EVENT = "ios-glass-search-submitted";
const SEARCH_CLOSED_EVENT = "ios-glass-search-closed";
const KEYBOARD_EVENT = "ios-glass-keyboard";
const MINI_PLAYER_ACTION_EVENT = "ios-glass-mini-player-action";
const MINI_PLAYER_METRICS_EVENT = "ios-glass-mini-player-metrics";

const NATIVE_TAB_BAR_KEY = Symbol("ios-native-tab-bar");
const NATIVE_MINI_PLAYER_KEY = Symbol("ios-native-mini-player");

const DETECTED_IOS = (() => {
  try {
    return platform() === "ios";
  } catch {
    return false;
  }
})();

let testOverride: boolean | null = null;

export function __setNativeGlassForTests(enabled: boolean | null): void {
  testOverride = enabled;
}

export function isNativeGlassEnabled(): boolean {
  return testOverride ?? DETECTED_IOS;
}

export interface NativeTabItemSpec {
  id: string;
  label: string;
  icon: string;
  selectedIcon: string;
  /** Whether the label stands under the icon; VoiceOver reads it either way. */
  showLabel: boolean;
}

export interface NativeTabBarMetrics {
  height: number;
  safeBottom: number;
  liquidGlass: boolean;
}

export interface NativeTopBarMetrics {
  height: number;
  safeTop: number;
}

export type NativeTopBarAction = "back" | "menu" | "logo" | "search" | "notifications" | "settings" | "profile";
export type NativeMiniPlayerAction = "expand" | "togglePlay" | "next" | "close";

export interface NativeActionSheetItem {
  id: string;
  label: string;
  destructive?: boolean;
}

interface TabSelectedPayload {
  id: string;
  reselected: boolean;
}

interface TopBarActionPayload {
  action: NativeTopBarAction;
}

interface SearchQueryPayload {
  query: string;
}

interface MiniPlayerActionPayload {
  action: NativeMiniPlayerAction;
}

interface MiniPlayerMetricsPayload {
  reservedHeight: number;
  seq?: number;
}

export interface TabDescriptor {
  id: string;
  label: string;
}

const TAB_SF_SYMBOLS: Record<string, { icon: string; selectedIcon: string }> = {
  home: { icon: "house", selectedIcon: "house.fill" },
  shorts: { icon: "play.rectangle.on.rectangle", selectedIcon: "play.rectangle.on.rectangle.fill" },
  music: { icon: "music.note", selectedIcon: "music.note" },
  subscriptions: { icon: "rectangle.stack.badge.play", selectedIcon: "rectangle.stack.badge.play.fill" },
  library: { icon: "books.vertical", selectedIcon: "books.vertical.fill" },
  explore: { icon: "safari", selectedIcon: "safari.fill" },
  [MORE_TAB_ID]: { icon: "ellipsis", selectedIcon: "ellipsis" },
};

const FALLBACK_SYMBOL = { icon: "circle", selectedIcon: "circle.fill" };

export function buildNativeTabItems(
  shown: readonly TabDescriptor[],
  hasOverflow: boolean,
  moreLabel: string,
  showLabel = true,
): NativeTabItemSpec[] {
  const items: NativeTabItemSpec[] = shown.map((tab) => {
    const symbols = TAB_SF_SYMBOLS[tab.id] ?? FALLBACK_SYMBOL;
    return {
      id: tab.id,
      label: tab.label,
      icon: symbols.icon,
      selectedIcon: symbols.selectedIcon,
      showLabel,
    };
  });
  if (hasOverflow) {
    items.push({
      id: MORE_TAB_ID,
      label: moreLabel,
      icon: TAB_SF_SYMBOLS[MORE_TAB_ID]!.icon,
      selectedIcon: TAB_SF_SYMBOLS[MORE_TAB_ID]!.selectedIcon,
      showLabel,
    });
  }
  return items;
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function readDomThemeAppearance(): { dark: boolean; accentHex: string | null } {
  if (typeof document === "undefined") {
    return { dark: true, accentHex: null };
  }
  const root = document.documentElement;
  const variant = root.getAttribute("data-theme-variant");
  const dark = variant !== "light";
  const rawPrimary = root.style.getPropertyValue(BAR_ACCENT_VAR).trim() || getComputedStyle(root).getPropertyValue("--color-primary-val").trim();
  const accentHex = HEX_COLOR.test(rawPrimary) ? rawPrimary : null;
  return { dark, accentHex };
}

export function readCssPxVar(name: string): number {
  if (typeof document === "undefined") return 0;
  const raw = document.documentElement.style.getPropertyValue(name) || getComputedStyle(document.documentElement).getPropertyValue(name);
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

const METRICS_ATTEMPTS = 10;
const METRICS_RETRY_MS = 600;

/**
 * A bar's size once it is set up. A busy launch can outlast the wait for that answer while the bar
 * still appears, and without its size the page would lie under it, so the size is asked for again.
 */
async function metricsOf<T>(configured: Promise<T>, command: string): Promise<T> {
  let answer = configured;
  for (let attempt = 1; ; attempt++) {
    try {
      return await answer;
    } catch (error) {
      if (attempt === METRICS_ATTEMPTS) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, METRICS_RETRY_MS));
      answer = invoke<T>(command);
    }
  }
}

const tabBarHeightListeners = new Set<(height: number) => void>();
let currentTabBarHeight = 0;

function notifyTabBarHeight(height: number): void {
  if (currentTabBarHeight === height) return;
  currentTabBarHeight = height;
  for (const listener of tabBarHeightListeners) listener(height);
}

const searchActiveListeners = new Set<(active: boolean) => void>();
let currentSearchActive = false;

export function setNativeSearchActive(active: boolean): void {
  if (currentSearchActive === active) return;
  currentSearchActive = active;
  for (const listener of searchActiveListeners) listener(active);
}

/** Reactive flag indicating whether the native Liquid Glass search bar is currently expanded. */
export function useNativeSearchActive(): boolean {
  const [active, setActive] = useState<boolean>(() => currentSearchActive);
  useEffect(() => {
    const sync = (next: boolean) => setActive(next);
    searchActiveListeners.add(sync);
    setActive(currentSearchActive);
    return () => {
      searchActiveListeners.delete(sync);
    };
  }, []);
  return active;
}

/** Reactive resting height (in px) of the native floating Liquid Glass tab bar, or 0 when absent. */
export function useNativeTabBarHeight(): number {
  const [height, setHeight] = useState<number>(() => currentTabBarHeight || readCssPxVar(NATIVE_TAB_BAR_HEIGHT_VAR));
  useEffect(() => {
    const sync = (next: number) => setHeight(next);
    tabBarHeightListeners.add(sync);
    setHeight(currentTabBarHeight || readCssPxVar(NATIVE_TAB_BAR_HEIGHT_VAR));
    return () => {
      tabBarHeightListeners.delete(sync);
    };
  }, []);
  return height;
}

const MODAL_SELECTOR = '[aria-modal="true"]:not([aria-hidden="true"])';

function hasVisibleModalDialog(inside?: Element | null): boolean {
  if (typeof document === "undefined") return false;
  return [...document.querySelectorAll(MODAL_SELECTOR)].some((dialog) => !inside || !dialog.contains(inside));
}

/**
 * Watches whether any accessible modal dialog (Download, Note, Save to Playlist, Confirm, etc.)
 * is currently mounted so native UIKit Liquid Glass chrome steps out of the way instead of
 * overlapping modal titles and inputs. Chrome that belongs to a dialog itself, such as the full music
 * player's, passes an element `inside` it so that only dialogs over that one count.
 */
export function useModalDialogOpen(enabled: boolean, inside?: { readonly current: Element | null }): boolean {
  const [open, setOpen] = useState<boolean>(() => (enabled && !inside ? hasVisibleModalDialog() : false));
  useEffect(() => {
    if (!enabled || typeof document === "undefined") {
      setOpen(false);
      return;
    }
    const check = () => setOpen(hasVisibleModalDialog(inside?.current));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-modal", "aria-hidden"],
    });
    return () => observer.disconnect();
  }, [enabled, inside]);
  return open;
}

export function applyNativeTabBarMetrics(metrics: NativeTabBarMetrics | null, barPresent: boolean): void {
  if (typeof document === "undefined") return;
  const height = barPresent && metrics && metrics.height > 0 ? Math.round(metrics.height) : 0;
  const next = height > 0 ? `${height}px` : "";
  const prev = document.documentElement.style.getPropertyValue(NATIVE_TAB_BAR_HEIGHT_VAR);
  if (height > 0) {
    document.documentElement.style.setProperty(NATIVE_TAB_BAR_HEIGHT_VAR, next);
    const safeBottom = metrics && metrics.safeBottom > 0 ? Math.round(metrics.safeBottom) : 0;
    document.documentElement.style.setProperty(NATIVE_SAFE_BOTTOM_VAR, `${safeBottom}px`);
    reserveBottomSpace(NATIVE_TAB_BAR_KEY, height);
  } else {
    document.documentElement.style.removeProperty(NATIVE_TAB_BAR_HEIGHT_VAR);
    document.documentElement.style.removeProperty(NATIVE_SAFE_BOTTOM_VAR);
    releaseBottomSpace(NATIVE_TAB_BAR_KEY);
  }
  notifyTabBarHeight(height);
  if (prev !== next && typeof window !== "undefined") {
    window.dispatchEvent(new Event("resize"));
  }
}

export function applyNativeTopBarMetrics(metrics: NativeTopBarMetrics | null, active: boolean): void {
  if (typeof document === "undefined") return;
  const height = active && metrics && metrics.height > 0 ? Math.round(metrics.height) : 0;
  const next = height > 0 ? `${height}px` : "";
  const prev = document.documentElement.style.getPropertyValue(NATIVE_TOP_BAR_HEIGHT_VAR);
  if (height > 0) {
    document.documentElement.style.setProperty(NATIVE_TOP_BAR_HEIGHT_VAR, next);
    document.documentElement.style.setProperty(NATIVE_APP_SAFE_TOP_VAR, "0px");
  } else {
    document.documentElement.style.removeProperty(NATIVE_TOP_BAR_HEIGHT_VAR);
    document.documentElement.style.removeProperty(NATIVE_APP_SAFE_TOP_VAR);
  }
  if (prev !== next && typeof window !== "undefined") {
    window.dispatchEvent(new Event("resize"));
  }
}

let lastMiniPlayerMetricsSeq = 0;

export function resetNativeMiniPlayerMetricsSeq(): void {
  lastMiniPlayerMetricsSeq = 0;
}

/**
 * Applies native Music Mini-Player bottom space only when its monotonic `seq` is not older than
 * the latest applied update, preventing an earlier `ios_glass_update_music_mini_player` invoke
 * from clobbering a newer `sync_with_tab_bar` metrics event while scrolling.
 */
export function applyNativeMiniPlayerMetrics(reservedHeight: number, seq?: number): boolean {
  if (typeof seq === "number" && Number.isFinite(seq)) {
    if (seq < lastMiniPlayerMetricsSeq) return false;
    lastMiniPlayerMetricsSeq = seq;
  }
  applyNativeMiniPlayerSpace(reservedHeight);
  return true;
}

export function applyNativeMiniPlayerSpace(reservedHeight: number): void {
  if (typeof document === "undefined") return;
  const height = reservedHeight > 0 ? Math.round(reservedHeight) : 0;
  const next = height > 0 ? `${height}px` : "";
  const prev = document.documentElement.style.getPropertyValue(NATIVE_MINI_PLAYER_BOTTOM_VAR);
  if (height > 0) {
    document.documentElement.style.setProperty(NATIVE_MINI_PLAYER_BOTTOM_VAR, next);
    reserveBottomSpace(NATIVE_MINI_PLAYER_KEY, height);
    document.documentElement.removeAttribute("data-bars-down");
    if (!prev && typeof window !== "undefined") {
      window.dispatchEvent(new Event("flow-ios-mini-player-active"));
    }
  } else {
    document.documentElement.style.removeProperty(NATIVE_MINI_PLAYER_BOTTOM_VAR);
    releaseBottomSpace(NATIVE_MINI_PLAYER_KEY);
  }
  if (prev !== next && typeof window !== "undefined") {
    window.dispatchEvent(new Event("resize"));
  }
}

const ROOT_TAB_PATHS = new Set(["/", "/shorts", "/music", "/subscriptions", "/library", "/explore"]);

/** Whether the top bar should show a Back chevron instead of the sidebar menu icon. */
export function isDetailRoute(pathname: string): boolean {
  const normalized = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return !ROOT_TAB_PATHS.has(normalized);
}

/** Concise label shown inside the floating left Liquid Glass pill. */
export function resolveTopBarTitle(
  pathname: string,
  labels: {
    home: string;
    shorts: string;
    music: string;
    subscriptions: string;
    library: string;
    explore: string;
    settings: string;
    search: string;
    history: string;
    downloads: string;
    sync: string;
  },
): string {
  if (pathname === "/" || pathname === "/feed") return labels.home;
  if (pathname.startsWith("/shorts")) return labels.shorts;
  if (pathname.startsWith("/music") || pathname.startsWith("/albums")) return labels.music;
  if (pathname.startsWith("/subscriptions")) return labels.subscriptions;
  if (pathname === "/library") return labels.library;
  if (pathname.startsWith("/explore")) return labels.explore;
  if (pathname.startsWith("/settings")) return labels.settings;
  if (pathname.startsWith("/search")) return labels.search;
  if (pathname.startsWith("/history")) return labels.history;
  if (pathname.startsWith("/downloads")) return labels.downloads;
  if (pathname.startsWith("/sync")) return labels.sync;
  // On Watch / Channel / Playlist detail pages, keep the Back pill compact with no redundant title.
  return "";
}

/** Dismisses the native search field's keyboard without leaving search mode. */
export function dismissNativeKeyboard(): void {
  if (!isNativeGlassEnabled()) return;
  void invoke("ios_glass_dismiss_keyboard").catch(() => {});
}

/** Opens a native iOS Liquid Glass action sheet (popover-anchored on iPad). */
export async function showNativeActionSheet(options: {
  title?: string;
  message?: string;
  items: readonly NativeActionSheetItem[];
  cancelLabel: string;
  anchorX?: number;
  anchorY?: number;
}): Promise<string | null> {
  if (!isNativeGlassEnabled()) return null;
  try {
    return await invoke<string | null>("ios_glass_show_action_sheet", {
      title: options.title ?? null,
      message: options.message ?? null,
      items: options.items,
      cancelLabel: options.cancelLabel,
      anchorX: options.anchorX ?? null,
      anchorY: options.anchorY ?? null,
    });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Hook 1: Native Liquid Glass UITabBar
// ---------------------------------------------------------------------------

export interface UseNativeGlassTabBarOptions {
  enabled: boolean;
  items: readonly NativeTabItemSpec[];
  selectedId: string | null;
  /** Whether the current route owns a bottom tab bar (even if temporarily scrolled away). */
  barPresent: boolean;
  /** Whether the native tab bar should currently be visible on screen. */
  visible: boolean;
  onSelectTab: (id: string, reselected: boolean) => void;
}

export function useNativeGlassTabBar({
  enabled,
  items,
  selectedId,
  barPresent,
  visible,
  onSelectTab,
}: UseNativeGlassTabBarOptions): void {
  const onSelectRef = useRef(onSelectTab);
  onSelectRef.current = onSelectTab;
  const lastMetricsRef = useRef<NativeTabBarMetrics | null>(null);
  const barPresentRef = useRef(barPresent);
  barPresentRef.current = barPresent;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const itemsKey = useMemo(
    () => items.map((it) => `${it.id}:${it.label}:${it.icon}:${it.selectedIcon}:${it.showLabel}`).join("|"),
    [items],
  );

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void listen<TabSelectedPayload>(TAB_SELECTED_EVENT, (event) => {
      if (disposed || !event.payload?.id) return;
      onSelectRef.current(event.payload.id, Boolean(event.payload.reselected));
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const { dark, accentHex } = readDomThemeAppearance();

    const configured = invoke<NativeTabBarMetrics>("ios_glass_configure_tab_bar", {
      items,
      selectedId: selectedIdRef.current,
      visible: visibleRef.current,
      dark,
      accentHex,
    });
    void metricsOf(configured, "ios_glass_tab_bar_metrics")
      .then((metrics) => {
        if (cancelled) return;
        lastMetricsRef.current = metrics;
        applyNativeTabBarMetrics(metrics, barPresentRef.current);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, itemsKey]);

  useEffect(() => {
    if (!enabled) return;
    void invoke("ios_glass_set_selected_tab", { selectedId }).catch(() => {});
  }, [enabled, selectedId]);

  useEffect(() => {
    if (!enabled) return;
    void invoke("ios_glass_set_tab_bar_visible", { visible, animated: true }).catch(() => {});
  }, [enabled, visible]);

  useEffect(() => {
    if (!enabled) return;
    applyNativeTabBarMetrics(lastMetricsRef.current, barPresent);
  }, [enabled, barPresent]);

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    let lastKey = "";
    const pushAppearance = () => {
      const { dark, accentHex } = readDomThemeAppearance();
      const nextKey = `${dark ? "1" : "0"}:${accentHex ?? ""}`;
      if (nextKey === lastKey) return;
      lastKey = nextKey;
      void invoke("ios_glass_set_tab_bar_appearance", { dark, accentHex }).catch(() => {});
    };
    pushAppearance();
    const observer = new MutationObserver(pushAppearance);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "data-theme", "data-theme-variant"],
    });
    return () => observer.disconnect();
  }, [enabled]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    let timer = 0;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void invoke<NativeTabBarMetrics>("ios_glass_tab_bar_metrics")
          .then((metrics) => {
            lastMetricsRef.current = metrics;
            applyNativeTabBarMetrics(metrics, barPresentRef.current);
          })
          .catch(() => {});
      }, 120);
    };
    window.addEventListener("resize", refresh);
    window.addEventListener("orientationchange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("orientationchange", refresh);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    return () => {
      applyNativeTabBarMetrics(null, false);
      void invoke("ios_glass_set_tab_bar_visible", { visible: false, animated: false }).catch(() => {});
    };
  }, [enabled]);
}

// ---------------------------------------------------------------------------
// Hook 2: Native Liquid Glass Top Bar & Search
// ---------------------------------------------------------------------------

export interface UseNativeGlassTopBarOptions {
  enabled: boolean;
  visible: boolean;
  title: string;
  showBack: boolean;
  showMenu: boolean;
  /** Flow's badge before the title. */
  showLogo: boolean;
  showSettings: boolean;
  unreadCount: number;
  searching: boolean;
  searchPlaceholder: string;
  searchQuery: string;
  leadingInset: number;
  onAction: (action: NativeTopBarAction) => void;
  onSearchChange: (query: string) => void;
  onSearchSubmit: (query: string) => void;
  onSearchClose: () => void;
}

export function useNativeGlassTopBar({
  enabled,
  visible,
  title,
  showBack,
  showMenu,
  showLogo,
  showSettings,
  unreadCount,
  searching,
  searchPlaceholder,
  searchQuery,
  leadingInset,
  onAction,
  onSearchChange,
  onSearchSubmit,
  onSearchClose,
}: UseNativeGlassTopBarOptions): void {
  const callbacksRef = useRef({ onAction, onSearchChange, onSearchSubmit, onSearchClose });
  callbacksRef.current = { onAction, onSearchChange, onSearchSubmit, onSearchClose };
  const lastMetricsRef = useRef<NativeTopBarMetrics | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(false);
  const shownLook = useRef<{ title: string; showBack: boolean; showMenu: boolean; showLogo: boolean; showSettings: boolean } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    const bind = async () => {
      const fns = await Promise.all([
        listen<TopBarActionPayload>(TOPBAR_ACTION_EVENT, (ev) => {
          if (!disposed && ev.payload?.action) callbacksRef.current.onAction(ev.payload.action);
        }),
        listen<SearchQueryPayload>(SEARCH_CHANGED_EVENT, (ev) => {
          if (!disposed) callbacksRef.current.onSearchChange(ev.payload?.query ?? "");
        }),
        listen<SearchQueryPayload>(SEARCH_SUBMITTED_EVENT, (ev) => {
          if (!disposed) callbacksRef.current.onSearchSubmit(ev.payload?.query ?? "");
        }),
        listen(SEARCH_CLOSED_EVENT, () => {
          if (!disposed) callbacksRef.current.onSearchClose();
        }),
        listen<{ height?: number; duration?: number }>(KEYBOARD_EVENT, (ev) => {
          if (disposed || typeof document === "undefined") return;
          const height = Math.max(0, Math.round(ev.payload?.height ?? 0));
          const duration = typeof ev.payload?.duration === "number" ? ev.payload.duration : 0.25;
          if (height > 0) {
            document.documentElement.style.setProperty(NATIVE_KEYBOARD_HEIGHT_VAR, `${height}px`);
          } else {
            document.documentElement.style.removeProperty(NATIVE_KEYBOARD_HEIGHT_VAR);
          }
          window.dispatchEvent(new CustomEvent("flow-ios-keyboard", { detail: { height, duration } }));
        }),
      ]);
      if (disposed) fns.forEach((fn) => fn());
      else unlisteners.push(...fns);
    };
    void bind().catch(() => {});

    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const { dark, accentHex } = readDomThemeAppearance();
    const animated = mountedRef.current;
    mountedRef.current = true;
    // A bar on its way out keeps the title and buttons of the page it leaves with.
    const look = { title, showBack, showMenu, showLogo, showSettings };
    if (visible) shownLook.current = look;

    const configured = invoke<NativeTopBarMetrics>("ios_glass_configure_top_bar", {
      config: {
        visible,
        animated,
        pageShift: runningPageShift(),
        ...(shownLook.current ?? look),
        unreadCount,
        searching,
        searchPlaceholder,
        searchQuery,
        leadingInset,
        dark,
        accentHex,
      },
    });
    void metricsOf(configured, "ios_glass_top_bar_metrics")
      .then((metrics) => {
        if (cancelled) return;
        lastMetricsRef.current = metrics;
        applyNativeTopBarMetrics(metrics, true);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    visible,
    title,
    showBack,
    showMenu,
    showLogo,
    showSettings,
    unreadCount,
    searching,
    searchPlaceholder,
    searchQuery,
    leadingInset,
  ]);

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    let lastKey = "";
    const pushAppearance = () => {
      const { dark, accentHex } = readDomThemeAppearance();
      const nextKey = `${dark ? "1" : "0"}:${accentHex ?? ""}`;
      if (nextKey === lastKey) return;
      lastKey = nextKey;
      void invoke("ios_glass_set_top_bar_appearance", { dark, accentHex }).catch(() => {});
    };
    pushAppearance();
    const observer = new MutationObserver(pushAppearance);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "data-theme", "data-theme-variant"],
    });
    return () => observer.disconnect();
  }, [enabled]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    let timer = 0;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void invoke<NativeTopBarMetrics>("ios_glass_top_bar_metrics")
          .then((metrics) => {
            lastMetricsRef.current = metrics;
            applyNativeTopBarMetrics(metrics, true);
          })
          .catch(() => {});
      }, 120);
    };
    window.addEventListener("resize", refresh);
    window.addEventListener("orientationchange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("orientationchange", refresh);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    return () => {
      mountedRef.current = false;
      applyNativeTopBarMetrics(null, false);
      void invoke("ios_glass_set_top_bar_visible", { visible: false, animated: false }).catch(() => {});
    };
  }, [enabled]);
}

// ---------------------------------------------------------------------------
// Hook 3: Native Liquid Glass Music Mini-Player
// ---------------------------------------------------------------------------

export interface UseNativeGlassMusicMiniPlayerOptions {
  enabled: boolean;
  visible: boolean;
  title: string;
  artist: string;
  artworkUrl: string | null;
  isPlaying: boolean;
  hasNext: boolean;
  bottomOffset: number;
  leadingInset: number;
  onAction: (action: NativeMiniPlayerAction) => void;
}

export function useNativeGlassMusicMiniPlayer({
  enabled,
  visible,
  title,
  artist,
  artworkUrl,
  isPlaying,
  hasNext,
  bottomOffset,
  leadingInset,
  onAction,
}: UseNativeGlassMusicMiniPlayerOptions): void {
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let unlistenAction: (() => void) | null = null;
    let unlistenMetrics: (() => void) | null = null;
    void listen<MiniPlayerActionPayload>(MINI_PLAYER_ACTION_EVENT, (ev) => {
      if (!disposed && ev.payload?.action) onActionRef.current(ev.payload.action);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlistenAction = fn;
      })
      .catch(() => {});
    void listen<MiniPlayerMetricsPayload>(MINI_PLAYER_METRICS_EVENT, (ev) => {
      if (disposed) return;
      const reserved = visibleRef.current ? (ev.payload?.reservedHeight ?? 0) : 0;
      applyNativeMiniPlayerMetrics(reserved, ev.payload?.seq);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlistenMetrics = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenAction?.();
      unlistenMetrics?.();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const { dark, accentHex } = readDomThemeAppearance();

    void invoke<MiniPlayerMetricsPayload | number>("ios_glass_update_music_mini_player", {
      state: {
        visible,
        title,
        artist,
        artworkUrl,
        isPlaying,
        hasNext,
        bottomOffset,
        leadingInset,
        dark,
        accentHex,
      },
    })
      .then((metrics) => {
        if (cancelled) return;
        const reservedHeight = typeof metrics === "number" ? metrics : (metrics?.reservedHeight ?? 0);
        const seq = typeof metrics === "number" ? undefined : metrics?.seq;
        applyNativeMiniPlayerMetrics(visible ? reservedHeight : 0, seq);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [enabled, visible, title, artist, artworkUrl, isPlaying, hasNext, bottomOffset, leadingInset]);

  useEffect(() => {
    if (!enabled) return;
    return () => {
      applyNativeMiniPlayerSpace(0);
      void invoke("ios_glass_update_music_mini_player", {
        state: {
          visible: false,
          title: "",
          artist: "",
          artworkUrl: null,
          isPlaying: false,
          hasNext: false,
          bottomOffset: 0,
          leadingInset: 0,
          dark: true,
          accentHex: null,
        },
      }).catch(() => {});
    };
  }, [enabled]);
}

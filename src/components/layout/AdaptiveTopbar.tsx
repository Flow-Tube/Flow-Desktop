import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, PanelLeftClose, PanelLeftOpen, Search, Settings } from "lucide-react";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useUiStore } from "../../store/useUiStore";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useNotificationStore } from "../../store/useNotificationStore";
import { useMusicPlayerStore } from "../../store/useMusicPlayerStore";
import { useMusicPlayerCovers } from "../../lib/useMusicPlayerCovers";
import { useMusicPlayerError } from "../../lib/useMusicPlayerError";
import { useSettingsSearchStore } from "../../store/useSettingsSearchStore";
import { usePageTitleStore } from "../../store/usePageTitleStore";
import { useWatchSheetStore } from "../../store/useWatchSheetStore";
import { resolveChannelId } from "../../lib/api/youtube";
import { prefetchStreamInfo } from "../../lib/streamResolution";
import { useRunSearch } from "../../lib/useRunSearch";
import { channelRoute, parseYoutubeUrl, routeForYoutubeUrl } from "../../lib/youtubeUrl";
import Logo from "../common/Logo";
import { IconButton } from "../ui/IconButton";
import { TopbarSearch } from "./TopbarSearch";
import { NativeGlassSearchSuggestions } from "./NativeGlassSearchSuggestions";
import { SIDEBAR_MENU_BUTTON_ID } from "./Topbar";
import { navigationHiddenOn } from "./AdaptiveNavigation";
import { NotificationsBell } from "../notifications/NotificationsBell";
import { ProfileMenuButton } from "../profiles/ProfileMenuButton";
import { SETTINGS } from "../../lib/settings/schema";
import { getString } from "../../lib/i18n/index";
import { FOCUS_SEARCH_EVENT } from "../../lib/windowEvents";
import { canGoBack } from "../../lib/appHistory";
import { toggleDeepFlow } from "../../lib/deepFlow";
import { useUsesNavigationRail } from "../../lib/adaptive/useWindowSizeClass";
import { useBarHidden } from "../../lib/adaptive/barVisibility";
import {
  isDetailRoute,
  isNativeGlassEnabled,
  resolveTopBarTitle,
  setNativeSearchActive,
  useModalDialogOpen,
  useNativeGlassMusicMiniPlayer,
  useNativeGlassTopBar,
  useNativeTabBarHeight,
  type NativeMiniPlayerAction,
  type NativeTopBarAction,
} from "../../lib/nativeGlass";

function useRailLeadingInset(enabled: boolean, usesRail: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (!enabled || !usesRail || typeof document === "undefined") {
      setInset(0);
      return;
    }
    const measure = () => {
      const rail = document.querySelector<HTMLElement>("[data-flow-nav='rail']");
      setInset(rail ? Math.round(rail.getBoundingClientRect().width) : 0);
    };
    measure();
    const rail = document.querySelector<HTMLElement>("[data-flow-nav='rail']");
    const observer = rail && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (rail) observer?.observe(rail);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [enabled, usesRail]);
  return inset;
}

/*
  On iOS, renders the native Liquid Glass floating Top Bar (UIGlassContainerEffect + interactive
  UIGlassEffect pills + native UITextField search) and the native Liquid Glass Music Mini-Player
  bar above the UITabBar, keeping NotificationsBell & ProfileMenuButton mounted in a zero-size
  popover host so their full menus anchor cleanly underneath the glass pills.

  Off iOS (Android / Desktop / tests), renders Flow for Android's HTML AdaptiveTopbar unchanged.
*/
export function AdaptiveTopbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const usesRail = useUsesNavigationRail();
  const nativeGlass = isNativeGlassEnabled();
  const toggleDrawer = useUiStore((s) => s.toggleWatchSidebar);
  const drawerOpen = useUiStore((s) => s.isWatchSidebarOpen);
  const isFullscreen = usePlayerStore((s) => s.isVideoFullscreen);
  const isWatchPage = location.pathname.startsWith("/watch/");
  const isShortsPage = location.pathname.startsWith("/shorts");
  const isSettingsPage = /^\/settings\/?$/.test(location.pathname);
  const hasOwnGlassBar =
    isSettingsPage || location.pathname === "/feed" || location.pathname === "/sponsorblock";
  const seeThrough = usePlayerStore((s) => s.isAmbientSpreadShown && s.isPlayerBelowTopbar) && isWatchPage;
  const showAppLogo = useAppSettingsStore((s) => s.values[SETTINGS.SHOW_APP_LOGO_ICON] !== "false");
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const settingsQuery = useSettingsSearchStore((s) => s.query);
  const setSettingsQuery = useSettingsSearchStore((s) => s.setQuery);
  const runSearch = useRunSearch();
  const scrolledAway = useBarHidden();

  // Music mini-player state (driven natively in Liquid Glass on iOS).
  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const musicPlaying = useMusicPlayerStore((s) => s.isPlaying);
  const hasNextTrack = useMusicPlayerStore(
    (s) => s.queue.length > 0 && (s.currentIndex < s.queue.length - 1 || s.repeatMode === "all" || s.radioEnabled),
  );
  const musicFullOpen = useMusicPlayerCovers();

  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const bellHostRef = useRef<HTMLDivElement>(null);
  const profileHostRef = useRef<HTMLDivElement>(null);
  const publishedTitle = usePageTitleStore((s) => (s.path === location.pathname ? s.title : null));

  // Native Liquid Glass buttons sit above WKWebView, so tapping one does not trigger DOM
  // outside-click listeners on open AnchoredPortalMenus. Close sibling menus explicitly so
  // Notifications, Profile, and Search never stack on top of each other.
  const closeBellIfOpen = useCallback(() => {
    bellHostRef.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.click();
  }, []);

  const closeProfileIfOpen = useCallback(() => {
    profileHostRef.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.click();
  }, []);

  const dismissTopBarPopovers = useCallback(() => {
    closeBellIfOpen();
    closeProfileIfOpen();
    if (typeof document !== "undefined") {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  }, [closeBellIfOpen, closeProfileIfOpen]);

  // As on Android: a tap on the logo goes Home, a long press toggles Deep Flow.
  const logoPress = useRef<{ timer: number; fired: boolean }>({ timer: 0, fired: false });
  const endLogoPress = () => window.clearTimeout(logoPress.current.timer);

  // Keep search text aligned when navigating to /search?q=...
  const routeQuery = location.pathname === "/search" ? new URLSearchParams(location.search).get("q") ?? "" : null;
  useEffect(() => {
    if (routeQuery !== null) setSearchQuery(routeQuery);
  }, [routeQuery]);

  // Running a search, or any other navigation, exits search mode, closes topbar menus and watch sheets.
  useEffect(() => {
    setSearching(false);
    dismissTopBarPopovers();
    useWatchSheetStore.getState().closeSheet();
  }, [location.pathname, location.search, dismissTopBarPopovers]);
  useEffect(() => {
    if (!searching || nativeGlass) return;
    const frame = requestAnimationFrame(() => window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT)));
    return () => cancelAnimationFrame(frame);
  }, [searching, nativeGlass]);

  const railLeadingInset = useRailLeadingInset(nativeGlass, usesRail && !navigationHiddenOn(location.pathname));

  const title = useMemo(() => {
    const resolved = resolveTopBarTitle(location.pathname, {
      home: showAppLogo ? "Flow" : getString("home"),
      shorts: getString("sidebar_shorts"),
      music: getString("sidebar_music"),
      subscriptions: getString("subscriptions"),
      library: getString("library"),
      explore: getString("sidebar_explore"),
      settings: getString("settings_title"),
      search: getString("search"),
      history: getString("history"),
      downloads: getString("downloads"),
      sync: getString("sidebar_sync"),
    });
    if (resolved) return resolved;
    if (location.pathname.startsWith("/channel/") && publishedTitle) return publishedTitle;
    return "";
  }, [location.pathname, showAppLogo, publishedTitle]);

  const showBack = isDetailRoute(location.pathname);
  // Mobile-first navigation: all destinations live in the bottom tab bar, Library quick pills,
  // Home's Explore chip, and the Profile menu — no desktop hamburger sidebar drawer on iOS.
  const showMenu = !nativeGlass && !showBack && (!usesRail || navigationHiddenOn(location.pathname));
  const modalOpen = useModalDialogOpen(nativeGlass);
  const nativeTopBarVisible =
    !isFullscreen &&
    !drawerOpen &&
    !musicFullOpen &&
    !modalOpen &&
    !isShortsPage &&
    !isWatchPage &&
    // Settings, Your taste, and Extensions render a full-width glass bar of their own.
    !hasOwnGlassBar;

  const handleTopBarAction = useCallback(
    (action: NativeTopBarAction) => {
      switch (action) {
        case "back":
          dismissTopBarPopovers();
          setSearching(false);
          if (canGoBack()) navigate(-1);
          else navigate("/");
          break;
        case "menu":
          dismissTopBarPopovers();
          setSearching(false);
          toggleDrawer();
          break;
        case "logo":
          dismissTopBarPopovers();
          if (location.pathname === "/search") {
            setSearching(true);
          } else {
            setSearching(false);
            navigate("/");
          }
          break;
        case "search":
          dismissTopBarPopovers();
          if (location.pathname !== "/search" && !isSettingsPage) setSearchQuery("");
          setSearching(true);
          break;
        case "notifications":
          closeProfileIfOpen();
          setSearching(false);
          bellHostRef.current?.querySelector<HTMLButtonElement>("button")?.click();
          break;
        case "settings":
          dismissTopBarPopovers();
          setSearching(false);
          navigate("/settings");
          break;
        case "profile":
          closeBellIfOpen();
          setSearching(false);
          profileHostRef.current?.querySelector<HTMLButtonElement>("button")?.click();
          break;
      }
    },
    [
      closeBellIfOpen,
      closeProfileIfOpen,
      dismissTopBarPopovers,
      isSettingsPage,
      location.pathname,
      navigate,
      toggleDrawer,
    ],
  );

  const handleSearchChange = useCallback(
    (query: string) => {
      if (isSettingsPage) {
        setSettingsQuery(query);
      } else {
        setSearchQuery(query);
      }
    },
    [isSettingsPage, setSettingsQuery],
  );

  const handleSearchSubmit = useCallback(
    (query: string) => {
      const trimmed = query.trim();
      setSearching(false);
      if (isSettingsPage) {
        setSettingsQuery(trimmed);
        return;
      }
      if (!trimmed) return;
      const parsed = parseYoutubeUrl(trimmed);
      if (parsed) {
        const directRoute = routeForYoutubeUrl(parsed);
        if (directRoute) {
          if (parsed.kind === "video" || parsed.kind === "short") {
            prefetchStreamInfo(parsed.videoId, { plainLinks: parsed.kind === "short" });
          }
          navigate(directRoute);
          return;
        }
        if (parsed.kind === "resolveChannel") {
          void resolveChannelId(parsed.url)
            .then((channelId) => navigate(channelRoute(channelId, parsed.music)))
            .catch(() => runSearch(parsed.query || trimmed));
          return;
        }
      }
      runSearch(trimmed);
    },
    [isSettingsPage, navigate, runSearch, setSettingsQuery],
  );

  const handleSearchClose = useCallback(() => {
    setSearching(false);
    if (isSettingsPage) setSettingsQuery("");
  }, [isSettingsPage, setSettingsQuery]);

  useNativeGlassTopBar({
    enabled: nativeGlass,
    visible: nativeTopBarVisible,
    title,
    showBack,
    showMenu,
    showLogo: showAppLogo && !showBack,
    showSettings: !isSettingsPage,
    unreadCount,
    searching,
    searchPlaceholder: isSettingsPage ? getString("settings_search_placeholder") : getString("search"),
    searchQuery: isSettingsPage ? settingsQuery : searchQuery,
    leadingInset: railLeadingInset,
    onAction: handleTopBarAction,
    onSearchChange: handleSearchChange,
    onSearchSubmit: handleSearchSubmit,
    onSearchClose: handleSearchClose,
  });

  useEffect(() => {
    if (!nativeGlass) return;
    setNativeSearchActive(searching);
    return () => setNativeSearchActive(false);
  }, [nativeGlass, searching]);

  // Native Liquid Glass Music Mini-Player bar (replaces HTML dock bar on iOS).
  // Hidden on `/watch/` so it never covers video recommendations while watching a video.
  const musicMiniVisible =
    nativeGlass &&
    currentTrack !== null &&
    !musicFullOpen &&
    !isWatchPage &&
    !isShortsPage &&
    !isFullscreen &&
    !drawerOpen &&
    !modalOpen &&
    !searching;
  const tabBarShownNow =
    !usesRail &&
    !navigationHiddenOn(location.pathname) &&
    !isFullscreen &&
    !drawerOpen &&
    !modalOpen &&
    !searching &&
    !scrolledAway;
  const tabBarH = useNativeTabBarHeight();
  const miniBottomOffset = tabBarShownNow && tabBarH > 0 ? tabBarH : 0;

  const handleMiniPlayerAction = useCallback((action: NativeMiniPlayerAction) => {
    const store = useMusicPlayerStore.getState();
    switch (action) {
      case "expand":
        store.openOverlay("full");
        break;
      case "togglePlay":
        if (store.streamError) store.retryCurrentTrack();
        else store.togglePlay();
        break;
      case "next":
        store.next();
        break;
      case "close":
        store.dismiss();
        break;
    }
  }, []);

  const musicError = useMusicPlayerError();
  const miniArtist =
    musicError.errorInfo?.title ??
    (currentTrack?.artists?.map((a) => a.name).filter(Boolean).join(", ") ?? "");

  useNativeGlassMusicMiniPlayer({
    enabled: nativeGlass,
    visible: musicMiniVisible,
    title: currentTrack?.title ?? "",
    artist: miniArtist,
    artworkUrl: currentTrack?.thumbnail ?? null,
    isPlaying: musicPlaying,
    hasNext: hasNextTrack,
    bottomOffset: miniBottomOffset,
    leadingInset: railLeadingInset,
    onAction: handleMiniPlayerAction,
  });

  if (nativeGlass) {
    // Invisible popover hosts anchored cleanly underneath the native Liquid Glass right pill so
    // Flow's Notifications panel and Profile menu open at the exact right screen position, plus
    // live YouTube/Music/History search suggestions while native search mode is active.
    return (
      <>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed end-3 top-[calc(var(--ios-topbar-height,96px)-8px)] z-40 flex h-0 items-start gap-2 opacity-0"
        >
          <div ref={bellHostRef}>
            <NotificationsBell />
          </div>
          <div ref={profileHostRef}>
            <ProfileMenuButton />
          </div>
        </div>
        {searching && !isSettingsPage && (
          <NativeGlassSearchSuggestions
            query={searchQuery}
            onFill={setSearchQuery}
            onClose={handleSearchClose}
          />
        )}
      </>
    );
  }

  if (isWatchPage) return null;

  const shell = `sticky top-0 z-40 flex h-14 items-center border-b border-transparent px-3 ${
    seeThrough ? "bg-transparent transition-colors duration-200 ease-out" : "bg-background"
  }`;

  if (searching) {
    return (
      <header className={`${shell} gap-1`}>
        <IconButton aria-label={getString("topbar_back")} onClick={() => setSearching(false)}>
          <ArrowLeft className="rtl:-scale-x-100" />
        </IconButton>
        <div className="flex min-w-0 flex-1 items-center">
          <TopbarSearch />
        </div>
      </header>
    );
  }

  const actions = (
    <div className="flex shrink-0 items-center gap-1">
      <IconButton data-flow-search-toggle aria-label={getString("search")} title={getString("search")} onClick={() => setSearching(true)}>
        <Search />
      </IconButton>
      <NotificationsBell />
      <IconButton onClick={() => navigate("/settings")} title={getString("settings_title")} aria-label={getString("settings_title")}>
        <Settings />
      </IconButton>
      <ProfileMenuButton />
    </div>
  );

  return (
    <header className={`${shell} justify-between gap-2`}>
      <div className="flex min-w-0 items-center gap-1">
        {(!usesRail || navigationHiddenOn(location.pathname)) && (
          <IconButton id={SIDEBAR_MENU_BUTTON_ID} aria-label={getString("sidebar_menu")} aria-expanded={drawerOpen} onClick={toggleDrawer}>
            {drawerOpen ? <PanelLeftClose className="rtl:-scale-x-100" /> : <PanelLeftOpen className="rtl:-scale-x-100" />}
          </IconButton>
        )}
        {showAppLogo && (
          <div
            className="flex cursor-pointer select-none items-center gap-2"
            onPointerDown={() => {
              logoPress.current.fired = false;
              logoPress.current.timer = window.setTimeout(() => {
                logoPress.current.fired = true;
                void toggleDeepFlow();
              }, 500);
            }}
            onPointerUp={endLogoPress}
            onPointerLeave={endLogoPress}
            onPointerCancel={endLogoPress}
            onContextMenu={(event) => event.preventDefault()}
            onClick={() => {
              if (!logoPress.current.fired) navigate("/");
            }}
          >
            <Logo size={32} showText={false} />
            <span className="text-[22px] font-extrabold uppercase leading-7 tracking-[1px] text-chrome-neutral-100">Flow</span>
          </div>
        )}
      </div>
      {actions}
    </header>
  );
}

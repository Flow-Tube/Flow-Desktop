import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { DeepFlowSearchToggle } from "../search/DeepFlowSearchToggle";
import { SearchSuggestionsPanel } from "../search/SearchSuggestionsPanel";
import { resolveChannelId } from "../../lib/api/youtube";
import { clearSearchHistoryAfterAsking } from "../../lib/clearSearchHistory";
import { useLinkPreview } from "../../lib/linkPreview";
import { dismissNativeKeyboard, NATIVE_KEYBOARD_HEIGHT_VAR, readCssPxVar } from "../../lib/nativeGlass";
import { buildSuggestionColumns, isUnsupportedLink, titleSideRows, type SuggestionRow } from "../../lib/searchSuggestions";
import { personPath, titlePath } from "../../lib/titles/paths";
import { getString } from "../../lib/i18n/index";
import { isTitlesSearchPlace } from "../../lib/titles/searchScope";
import { useTitleSuggestions } from "../../lib/titles/useTitleSearch";
import { useTitlesEnabled } from "../../lib/titles/useTitlesEnabled";
import { useAiListMatcher } from "../../lib/aiList/useAiList";
import { withoutAiMusic } from "../../lib/aiList/music";
import { SETTINGS } from "../../lib/settings/schema";
import { prefetchStreamInfo } from "../../lib/streamResolution";
import { useSearchSuggestions, warmSuggestionsOnFocus } from "../../lib/useSearchSuggestions";
import { channelRoute, routeForYoutubeUrl, type ParsedYoutubeUrl } from "../../lib/youtubeUrl";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useMusicHiddenFilter } from "../../store/useMusicActionsStore";
import { useMusicPlayerStore } from "../../store/useMusicPlayerStore";
import { useMusicEnabled } from "../../lib/useMusicContent";
import {
  useSearchHistoryStore,
  useTitleSearchHistoryStore,
  useVisibleSearchHistory,
} from "../../store/useSearchHistoryStore";
import type { SearchFilterState } from "../../lib/searchFilterState";
import { useRunSearch } from "../../lib/useRunSearch";

interface NativeGlassSearchSuggestionsProps {
  query: string;
  onFill: (value: string) => void;
  onClose: () => void;
}

/**
 * Renders Flow's live YouTube/Music/History search suggestions panel directly beneath the native
 * iOS Liquid Glass search pill while search mode is active.
 */
export function NativeGlassSearchSuggestions({ query, onFill, onClose }: NativeGlassSearchSuggestionsProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const region = useAppSettingsStore((s) => s.values[SETTINGS.TRENDING_REGION]);
  const titlesScope = useTitlesEnabled() && isTitlesSearchPlace(location.pathname, location.search);
  const history = useVisibleSearchHistory(titlesScope);
  const historyStore = titlesScope ? useTitleSearchHistoryStore : useSearchHistoryStore;
  const suggestionsEnabled = useAppSettingsStore((s) => s.values[SETTINGS.SEARCH_SUGGESTIONS_ENABLED] !== "false");
  const recordYoutubeSearch = useSearchHistoryStore((s) => s.record);
  const recordTitleSearch = useTitleSearchHistoryStore((s) => s.record);
  const recordSearch = titlesScope ? recordTitleSearch : recordYoutubeSearch;
  const removeYoutubeSearch = useSearchHistoryStore((s) => s.remove);
  const removeTitleSearch = useTitleSearchHistoryStore((s) => s.remove);
  const removeSearch = titlesScope ? removeTitleSearch : removeYoutubeSearch;
  const runSearch = useRunSearch();
  const playQueue = useMusicPlayerStore((s) => s.playQueue);
  const isHiddenSong = useMusicHiddenFilter();
  const ai = useAiListMatcher();
  const musicEnabled = useMusicEnabled();

  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const suggestionsHostRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const keyboardOpenRef = useRef(true);
  const lastKeyboardHeightRef = useRef(readCssPxVar(NATIVE_KEYBOARD_HEIGHT_VAR));
  const pendingScrollResetRef = useRef(false);
  const resetTimersRef = useRef<number[]>([]);
  const resetFramesRef = useRef<number[]>([]);

  const clearScheduledResets = useCallback(() => {
    for (const id of resetFramesRef.current) cancelAnimationFrame(id);
    resetFramesRef.current = [];
    for (const id of resetTimersRef.current) window.clearTimeout(id);
    resetTimersRef.current = [];
  }, []);

  const resetPanelScrollLayer = useCallback(() => {
    const panel = suggestionsHostRef.current?.querySelector<HTMLElement>("#search-suggestions");
    if (!panel) return;
    const maxScroll = Math.max(0, panel.scrollHeight - panel.clientHeight);
    const clamped = Math.min(panel.scrollTop, maxScroll);
    // iOS WKWebView can keep a WKChildScrollView stranded at a stale composited scroll offset
    // when the panel grows to fit all rows after the keyboard hides (maxScroll drops to 0).
    // Toggling overflowY forces WebKit to re-sync its native scroll layer to the clamped offset.
    panel.style.overflowY = "hidden";
    panel.scrollTop = clamped;
    void panel.offsetHeight;
    panel.style.overflowY = "";
    panel.scrollTop = clamped;
  }, []);

  const scheduleScrollReset = useCallback(
    (delayMs?: number) => {
      const frame = requestAnimationFrame(() => {
        resetPanelScrollLayer();
      });
      resetFramesRef.current.push(frame);
      if (delayMs !== undefined) {
        const timer = window.setTimeout(() => {
          resetPanelScrollLayer();
        }, delayMs);
        resetTimersRef.current.push(timer);
      }
    },
    [resetPanelScrollLayer],
  );

  useEffect(() => {
    const syncKeyboard = (event: Event) => {
      const detail = (event as CustomEvent<{ height?: number; duration?: number }>).detail;
      const height = detail?.height;
      if (typeof height !== "number") return;
      const prevHeight = lastKeyboardHeightRef.current;
      lastKeyboardHeightRef.current = height;
      keyboardOpenRef.current = height > 0;
      if (height < prevHeight || height === 0) {
        pendingScrollResetRef.current = true;
        const durationMs = typeof detail?.duration === "number" ? Math.round(detail.duration * 1000) : 250;
        scheduleScrollReset(durationMs + 60);
      }
    };
    window.addEventListener("flow-ios-keyboard", syncKeyboard);
    return () => {
      window.removeEventListener("flow-ios-keyboard", syncKeyboard);
      clearScheduledResets();
    };
  }, [clearScheduledResets, scheduleScrollReset]);

  useEffect(() => {
    const panel = suggestionsHostRef.current?.querySelector<HTMLElement>("#search-suggestions");
    if (panel && panel.scrollTop !== 0) panel.scrollTop = 0;
  }, [query]);

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = event.touches[0]!.clientY;
  };

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const startY = touchStartYRef.current;
    if (startY === null || event.touches.length !== 1) return;
    if (Math.abs(event.touches[0]!.clientY - startY) < 12) return;
    touchStartYRef.current = null;
    if (keyboardOpenRef.current || readCssPxVar(NATIVE_KEYBOARD_HEIGHT_VAR) > 0) {
      keyboardOpenRef.current = false;
      pendingScrollResetRef.current = true;
      dismissNativeKeyboard();
    }
  };

  const handleTouchEnd = () => {
    touchStartYRef.current = null;
    if (pendingScrollResetRef.current) {
      pendingScrollResetRef.current = false;
      scheduleScrollReset(120);
    }
  };

  useEffect(() => {
    if (suggestionsEnabled && !query.trim()) warmSuggestionsOnFocus();
  }, [suggestionsEnabled, query]);

  const { suggestions, musicItems } = useSearchSuggestions(
    titlesScope ? "" : query,
    region,
    suggestionsEnabled,
    musicEnabled,
  );
  const titleSuggestions = useTitleSuggestions(query, titlesScope);

  const columns = useMemo(() => {
    const built = buildSuggestionColumns({
      query,
      history,
      suggestions,
      musicItems: withoutAiMusic(musicItems, ai),
      isHiddenSong,
      allHistory,
    });
    if (!titlesScope || !query.trim()) return built;
    return { main: built.main, side: titleSideRows(titleSuggestions.titles, titleSuggestions.people) };
  }, [query, history, suggestions, musicItems, isHiddenSong, ai, allHistory, titlesScope, titleSuggestions]);

  const firstRow = columns.main[0];
  const linkPreview = useLinkPreview(firstRow?.kind === "link" ? firstRow.parsed : null, suggestionsEnabled && !titlesScope);

  const hasRows = columns.main.length > 0 || columns.side.length > 0 || isUnsupportedLink(query);

  const runTextSearch = (text: string, searchFilters?: SearchFilterState) => {
    onFill(text);
    onClose();
    runSearch(text, searchFilters, titlesScope ? "titles" : undefined);
  };

  const openLink = async (parsed: ParsedYoutubeUrl, raw: string) => {
    const route = routeForYoutubeUrl(parsed);
    if (route) {
      if (parsed.kind === "video" || parsed.kind === "short") {
        prefetchStreamInfo(parsed.videoId, { plainLinks: parsed.kind === "short" });
      }
      onClose();
      navigate(route);
      return;
    }
    if (parsed.kind !== "resolveChannel") {
      runTextSearch(raw);
      return;
    }
    try {
      const channelId = await resolveChannelId(parsed.url);
      onClose();
      navigate(channelRoute(channelId, parsed.music));
    } catch {
      runTextSearch(parsed.query || raw);
    }
  };

  const pick = (row: SuggestionRow) => {
    if (row.kind === "history") {
      runTextSearch(row.query, titlesScope ? undefined : historyStore.getState().filtersOf(row.query));
      return;
    }
    if (row.kind === "query") {
      runTextSearch(row.text);
      return;
    }
    if (row.kind === "more") {
      setAllHistory(true);
      return;
    }
    if (row.kind === "link") {
      void openLink(row.parsed, query.trim());
      return;
    }
    recordSearch(query);
    onClose();
    if (row.kind === "title") {
      navigate(titlePath(row.title.kind, row.title.tmdb));
      return;
    }
    if (row.kind === "person") {
      navigate(personPath(row.person.id));
      return;
    }
    const item = row.item;
    switch (item.type) {
      case "song":
        void playQueue([item], 0);
        return;
      case "artist":
        navigate(item.isProfile ? `/channel/${item.id}` : `/music/artist/${item.id}`);
        return;
      case "album":
        navigate(`/music/album/${item.browseId}`);
        return;
      case "playlist":
        navigate(`/music/playlist/${item.id}`);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      data-flow-search-overlay="true"
      className="fixed inset-0 z-[140] flex flex-col pt-[var(--ios-topbar-height,96px)] pb-[calc(max(var(--ios-keyboard-height,0px),env(safe-area-inset-bottom,0px))+12px)]"
    >
      <button
        type="button"
        aria-label={getString("ios_search_close")}
        onClick={onClose}
        className="absolute inset-0 bg-chrome-black/60 backdrop-blur-xl"
      />
      {!query.trim() && (
        <div className="relative z-10 mx-3 shrink-0">
          <DeepFlowSearchToggle />
        </div>
      )}
      {hasRows && (
        <div
          ref={suggestionsHostRef}
          data-flow-search-suggestions-host="true"
          className="pointer-events-none relative z-10 mx-3 mt-1.5 flex min-h-0 flex-1 flex-col [&>#search-suggestions]:pointer-events-auto [&>#search-suggestions]:static [&>#search-suggestions]:inset-x-auto [&>#search-suggestions]:top-auto [&>#search-suggestions]:z-auto [&>#search-suggestions]:max-h-full [&>#search-suggestions]:min-h-0 [&>#search-suggestions]:touch-pan-y [&>#search-suggestions]:[-webkit-overflow-scrolling:touch]"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          <SearchSuggestionsPanel
            columns={columns}
            query={query}
            activeKey={activeKey}
            onHover={setActiveKey}
            onPick={pick}
            onFill={onFill}
            onRemoveHistory={removeSearch}
            onClearHistory={() => void clearSearchHistoryAfterAsking(titlesScope ? "titles" : "youtube")}
            linkPreview={linkPreview}
            unsupportedLink={isUnsupportedLink(query)}
          />
        </div>
      )}
    </div>,
    document.body,
  );
}

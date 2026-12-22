import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { DeepFlowSearchToggle } from "../search/DeepFlowSearchToggle";
import { SearchSuggestionsPanel } from "../search/SearchSuggestionsPanel";
import { resolveChannelId } from "../../lib/api/youtube";
import { clearSearchHistoryAfterAsking } from "../../lib/clearSearchHistory";
import { buildSuggestionColumns, isUnsupportedLink, titleSideRows, type SuggestionRow } from "../../lib/searchSuggestions";
import { personPath, titlePath } from "../../lib/titles/paths";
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

  const hasRows = columns.main.length > 0 || columns.side.length > 0 || isUnsupportedLink(query);

  const runTextSearch = (text: string, searchFilters?: SearchFilterState) => {
    onFill(text);
    onClose();
    runSearch(text, searchFilters, titlesScope ? "titles" : undefined);
  };

  const openLink = async (parsed: ParsedYoutubeUrl, raw: string) => {
    const route = routeForYoutubeUrl(parsed);
    if (route) {
      if (parsed.kind === "video" || parsed.kind === "short") prefetchStreamInfo(parsed.videoId);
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
      className="fixed inset-x-0 bottom-0 top-[var(--ios-topbar-height,96px)] z-[140]"
    >
      <button
        type="button"
        aria-label="Close search"
        onClick={onClose}
        className="absolute inset-0 bg-chrome-black/55 backdrop-blur-md"
      />
      {!query.trim() && (
        <div className="relative mx-3">
          <DeepFlowSearchToggle />
        </div>
      )}
      {hasRows && (
        <div className="relative mx-3 max-h-[calc(100dvh-var(--ios-topbar-height,96px)-var(--ios-keyboard-height,0px)-16px)]">
          <SearchSuggestionsPanel
            columns={columns}
            query={query}
            activeKey={activeKey}
            onHover={setActiveKey}
            onPick={pick}
            onFill={onFill}
            onRemoveHistory={removeSearch}
            onClearHistory={() => void clearSearchHistoryAfterAsking(titlesScope ? "titles" : "youtube")}
            unsupportedLink={isUnsupportedLink(query)}
          />
        </div>
      )}
    </div>,
    document.body,
  );
}

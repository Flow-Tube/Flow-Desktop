import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Loader2, Search, X } from 'lucide-react';
import { SearchSuggestionsPanel, suggestionOptionId } from '../search/SearchSuggestionsPanel';
import { resolveChannelId } from '../../lib/api/youtube';
import { clearSearchHistoryAfterAsking } from '../../lib/clearSearchHistory';
import { getString } from '../../lib/i18n/index';
import { useLinkPreview } from '../../lib/linkPreview';
import { buildSuggestionColumns, isUnsupportedLink, titleSideRows, type SuggestionRow } from '../../lib/searchSuggestions';
import { personPath, titlePath } from '../../lib/titles/paths';
import { isTitlesSearchPlace } from '../../lib/titles/searchScope';
import { useTitleSuggestions } from '../../lib/titles/useTitleSearch';
import { useTitlesEnabled } from '../../lib/titles/useTitlesEnabled';
import { useAiListMatcher } from '../../lib/aiList/useAiList';
import { withoutAiMusic } from '../../lib/aiList/music';
import { SETTINGS } from '../../lib/settings/schema';
import { prefetchStreamInfo } from '../../lib/streamResolution';
import { useSearchSuggestions, warmSuggestionsOnFocus } from '../../lib/useSearchSuggestions';
import { FOCUS_SEARCH_EVENT } from '../../lib/windowEvents';
import { channelRoute, parseYoutubeUrl, routeForYoutubeUrl, type ParsedYoutubeUrl } from '../../lib/youtubeUrl';
import { useAppSettingsStore } from '../../store/useAppSettingsStore';
import { useMusicHiddenFilter } from '../../store/useMusicActionsStore';
import { useMusicPlayerStore } from '../../store/useMusicPlayerStore';
import { useMusicEnabled } from '../../lib/useMusicContent';
import { useSearchHistoryStore, useTitleSearchHistoryStore, useVisibleSearchHistory } from '../../store/useSearchHistoryStore';
import { useSearchShortcutCaption } from '../../lib/shortcuts/useSearchShortcutCaption';
import { useSettingsSearchStore } from '../../store/useSettingsSearchStore';
import type { SearchFilterState } from '../../lib/searchFilterState';
import { useRunSearch } from '../../lib/useRunSearch';


export function TopbarSearch() {
  const searchKey = useSearchShortcutCaption();
  const navigate = useNavigate();
  const location = useLocation();
  // Only the Settings page itself; Import, Discover channels and Diagnostics live under /settings/ too.
  const isSettingsPage = /^\/settings\/?$/.test(location.pathname);
  const settingsQuery = useSettingsSearchStore((s) => s.query);
  const setSettingsQuery = useSettingsSearchStore((s) => s.setQuery);
  const clearSettingsQuery = useSettingsSearchStore((s) => s.clearQuery);

  const region = useAppSettingsStore((s) => s.values[SETTINGS.TRENDING_REGION]);
  const titlesScope = useTitlesEnabled() && !isSettingsPage && isTitlesSearchPlace(location.pathname, location.search);
  // Each scope keeps and shows only its own searches.
  const history = useVisibleSearchHistory(titlesScope);
  const historyStore = titlesScope ? useTitleSearchHistoryStore : useSearchHistoryStore;
  const suggestionsEnabled = useAppSettingsStore((s) => s.values[SETTINGS.SEARCH_SUGGESTIONS_ENABLED] !== 'false');
  const recordYoutubeSearch = useSearchHistoryStore((s) => s.record);
  const recordTitleSearch = useTitleSearchHistoryStore((s) => s.record);
  const recordSearch = titlesScope ? recordTitleSearch : recordYoutubeSearch;
  const runSearch = useRunSearch();
  const removeYoutubeSearch = useSearchHistoryStore((s) => s.remove);
  const removeTitleSearch = useTitleSearchHistoryStore((s) => s.remove);
  const removeSearch = titlesScope ? removeTitleSearch : removeYoutubeSearch;
  const playQueue = useMusicPlayerStore((s) => s.playQueue);
  const isHiddenSong = useMusicHiddenFilter();
  const ai = useAiListMatcher();

  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [allHistory, setAllHistory] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const musicEnabled = useMusicEnabled();
  // In the Movies & TV scope nothing typed goes to YouTube, and outside it nothing goes to TMDB.
  const { suggestions, musicItems } = useSearchSuggestions(
    isSettingsPage || titlesScope ? '' : text,
    region,
    suggestionsEnabled,
    musicEnabled,
  );
  const titleSuggestions = useTitleSuggestions(text, titlesScope);
  const columns = useMemo(() => {
    const built = buildSuggestionColumns({
      query: isSettingsPage ? '' : text,
      history,
      suggestions,
      musicItems: withoutAiMusic(musicItems, ai),
      isHiddenSong,
      allHistory,
    });
    if (!titlesScope || !text.trim()) return built;
    return { main: built.main, side: titleSideRows(titleSuggestions.titles, titleSuggestions.people) };
  }, [isSettingsPage, text, history, suggestions, musicItems, isHiddenSong, ai, allHistory, titlesScope, titleSuggestions]);
  const firstRow = columns.main[0];
  // In the Movies & TV scope nothing typed goes to YouTube, a link included.
  const linkPreview = useLinkPreview(firstRow?.kind === 'link' ? firstRow.parsed : null, open && suggestionsEnabled && !titlesScope);
  const rows = useMemo(() => [...columns.main, ...columns.side], [columns]);
  const panelVisible = !isSettingsPage && open && (rows.length > 0 || isUnsupportedLink(text));
  const currentValue = isSettingsPage ? settingsQuery : text;

  // The box shows the search on screen, including one run from elsewhere or reached with Back.
  const shownQuery = location.pathname === '/search' ? new URLSearchParams(location.search).get('q') ?? '' : null;
  useEffect(() => {
    if (shownQuery !== null) setText(shownQuery);
  }, [shownQuery]);

  // A changed row set invalidates whatever row the keyboard was on.
  useEffect(() => setActiveKey(null), [rows]);

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const focusSearch = () => {
      inputRef.current?.focus();
      inputRef.current?.select();
      setOpen(true);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener(FOCUS_SEARCH_EVENT, focusSearch);
    return () => {
      window.removeEventListener(FOCUS_SEARCH_EVENT, focusSearch);
      document.removeEventListener('mousedown', onOutside);
    };
  }, []);

  const close = () => {
    setOpen(false);
    setActiveKey(null);
    setAllHistory(false);
    inputRef.current?.blur();
  };

  const runTextSearch = (query: string, searchFilters?: SearchFilterState) => {
    setText(query);
    close();
    runSearch(query, searchFilters, titlesScope ? 'titles' : undefined);
  };

  const pick = (row: SuggestionRow) => {
    if (row.kind === 'history') return runTextSearch(row.query, titlesScope ? undefined : historyStore.getState().filtersOf(row.query));
    if (row.kind === 'query') return runTextSearch(row.text);
    if (row.kind === 'more') {
      setAllHistory(true);
      return;
    }
    if (row.kind === 'link') return void openLink(row.parsed, text.trim());
    recordSearch(text);
    close();
    if (row.kind === 'title') return navigate(titlePath(row.title.kind, row.title.tmdb));
    if (row.kind === 'person') return navigate(personPath(row.person.id));
    const item = row.item;
    switch (item.type) {
      case 'song':
        void playQueue([item], 0);
        return;
      case 'artist':
        navigate(item.isProfile ? `/channel/${item.id}` : `/music/artist/${item.id}`);
        return;
      case 'album':
        navigate(`/music/album/${item.browseId}`);
        return;
      case 'playlist':
        navigate(`/music/playlist/${item.id}`);
    }
  };

  const fill = (value: string) => {
    if (isSettingsPage) {
      setSettingsQuery(value);
    } else {
      setText(value);
      setOpen(true);
    }
    inputRef.current?.focus();
  };

  const onInputChange = (val: string) => {
    if (isSettingsPage) {
      setSettingsQuery(val);
    } else {
      setText(val);
      setOpen(true);
    }
  };

  const onClear = () => {
    if (isSettingsPage) {
      clearSettingsQuery();
      inputRef.current?.focus();
    } else {
      fill('');
    }
  };

  /** Opens what a pasted link points at; false when it can't, so the text is searched instead. */
  const openLink = async (parsed: ParsedYoutubeUrl, query: string): Promise<boolean> => {
    const route = routeForYoutubeUrl(parsed);
    if (route) {
      if (parsed.kind === 'video' || parsed.kind === 'short') prefetchStreamInfo(parsed.videoId, { plainLinks: parsed.kind === 'short' });
      close();
      navigate(route);
      return true;
    }
    if (parsed.kind !== 'resolveChannel') return false;
    // Handle / custom URLs have no channel id; the backend resolves it.
    setResolving(true);
    try {
      const channelId = await resolveChannelId(parsed.url);
      close();
      navigate(channelRoute(channelId, parsed.music));
    } catch {
      runTextSearch(parsed.query || query);
    } finally {
      setResolving(false);
    }
    return true;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSettingsPage) {
      inputRef.current?.blur();
      return;
    }
    const query = text.trim();
    if (!query || resolving) return;

    // A pasted YouTube / YT-Music URL opens the target directly instead of searching.
    const parsed = parseYoutubeUrl(query);
    if (parsed && (await openLink(parsed, query))) return;
    runTextSearch(query);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (panelVisible) {
        setOpen(false);
        setActiveKey(null);
      } else if (isSettingsPage) {
        if (settingsQuery) {
          clearSettingsQuery();
        } else {
          inputRef.current?.blur();
        }
      } else {
        inputRef.current?.blur();
      }
      return;
    }
    if (isSettingsPage || !panelVisible) return;

    const index = rows.findIndex((row) => row.key === activeKey);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = index < 0 ? (step > 0 ? 0 : rows.length - 1) : (index + step + rows.length) % rows.length;
      setActiveKey(rows[next]?.key ?? null);
      return;
    }
    const active = rows[index];
    if (!active) return;
    // Tab puts a highlighted search in the box to keep typing; otherwise it moves focus as usual.
    if (event.key === 'Tab' && !event.shiftKey && (active.kind === 'query' || active.kind === 'history')) {
      event.preventDefault();
      fill(active.kind === 'query' ? active.text : active.query);
      return;
    }
    // Enter on a highlighted row runs it; otherwise the form submits what was typed.
    if (event.key === 'Enter') {
      event.preventDefault();
      pick(active);
    } else if (event.key === 'Delete' && event.shiftKey && active.kind === 'history') {
      event.preventDefault();
      removeSearch(active.query);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <form
        onSubmit={submit}
        role="search"
        className={`flex h-10 w-full items-center gap-2 rounded-full border ps-1.5 pe-2 transition-colors duration-200 ease-out ${
          panelVisible
            ? 'border-chrome-neutral-700 bg-surface-container'
            : 'border-chrome-neutral-800 bg-surface-container-low hover:border-chrome-neutral-700 focus-within:border-chrome-neutral-700 focus-within:bg-surface-container'
        }`}
      >
        <button
          type="submit"
          disabled={resolving}
          aria-label={getString(isSettingsPage ? 'settings_search_placeholder' : 'search_submit')}
          title={getString(isSettingsPage ? 'settings_search_placeholder' : 'search_submit')}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors hover:bg-surface-container-highest hover:text-chrome-neutral-100 disabled:opacity-70"
        >
          {resolving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        </button>
        <input
          ref={inputRef}
          type="text"
          placeholder={getString(isSettingsPage ? 'settings_search_placeholder' : titlesScope ? 'titles_search_placeholder' : 'search_placeholder')}
          value={currentValue}
          {...(isSettingsPage
            ? { 'aria-label': getString('settings_search_placeholder') }
            : {
                role: 'combobox',
                'aria-expanded': panelVisible,
                'aria-controls': panelVisible ? 'search-suggestions' : undefined,
                'aria-autocomplete': 'list' as const,
                'aria-activedescendant': activeKey ? suggestionOptionId(activeKey) : undefined,
              })}
          autoComplete="off"
          spellCheck={false}
          onFocus={() => {
            if (isSettingsPage) return;
            setOpen(true);
            if (suggestionsEnabled && !text.trim()) warmSuggestionsOnFocus();
          }}
          onKeyDown={onKeyDown}
          onChange={(event) => onInputChange(event.target.value)}
          className="h-10 min-w-0 flex-1 bg-transparent text-sm text-chrome-neutral-100 outline-none placeholder:text-chrome-neutral-500"
        />
        {titlesScope ? (
          <span className="hidden shrink-0 rounded-full bg-surface-container-highest px-2.5 py-0.5 text-[11px] font-medium text-chrome-neutral-300 sm:block">
            {getString('titles_search_scope')}
          </span>
        ) : null}
        {currentValue ? (
          <button
            type="button"
            aria-label={getString('search_clear')}
            title={getString('search_clear')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClear}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors hover:bg-surface-container-highest hover:text-chrome-neutral-100"
          >
            <X className="h-4 w-4" />
          </button>
        ) : searchKey ? (
          <kbd dir="ltr" className="hidden shrink-0 rounded-md border border-chrome-neutral-700 px-1.5 py-0.5 font-sans text-[11px] font-medium text-chrome-neutral-500 lg:block">
            {searchKey}
          </kbd>
        ) : null}
      </form>

      {panelVisible ? (
        <SearchSuggestionsPanel
          columns={columns}
          query={text}
          activeKey={activeKey}
          onHover={setActiveKey}
          onPick={pick}
          onFill={fill}
          onRemoveHistory={removeSearch}
          onClearHistory={() => void clearSearchHistoryAfterAsking(titlesScope ? 'titles' : 'youtube')}
          linkPreview={linkPreview}
          unsupportedLink={isUnsupportedLink(text)}
        />
      ) : null}
    </div>
  );
}

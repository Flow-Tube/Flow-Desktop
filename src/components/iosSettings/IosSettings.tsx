import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BrainCircuit, ChevronLeft, ChevronRight, Search, SearchX, X } from "lucide-react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

import { PAGE_BAR_HEIGHT_VAR } from "../../lib/adaptive/miniPlayerCorner";
import { canGoBack } from "../../lib/appHistory";
import { getString, type StringKey } from "../../lib/i18n/index";
import { openExternal } from "../../lib/openExternal";
import { useTutorialStore } from "../../lib/iosTutorial";
import { hasSettingRow, highlightSettingRow } from "../../lib/settings/highlightSettingRow";
import { SETTINGS } from "../../lib/settings/schema";
import type { SettingEntry, SettingsTab } from "../../lib/settings/settingsIndex";
import { useDebounce } from "../../lib/useDebounce";
import { usePageEnterMotion } from "../../lib/usePageEnterMotion";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { useNewSettingsStore } from "../../store/useNewSettingsStore";
import { useSettingsSearchStore } from "../../store/useSettingsSearchStore";
import { SettingItem } from "../settings/SettingItem";
import { IOS_PAGES, PAGE_OF_CATEGORY, type Card, type IosPageId, type LinkRow } from "./pages";
import {
  iosEntries,
  iosRevealChain,
  isLink,
  linkOfRow,
  pageOfRow,
  pagesUnder,
  searchIosSettings,
  searchPathOfRow,
} from "./search";
import { RowSource } from "./slots";

interface SettingsRouteState {
  /** A page of these. */
  page?: IosPageId;
  /** A category of upstream's, from links elsewhere in the app. */
  settingsCategory?: SettingsTab;
  /** The row to show on it, then the rows that reveal it. */
  row?: StringKey[];
}

/** Where each page was scrolled to, for coming back to it. */
const scrollPositions = new Map<IosPageId, number>();

/** How long a page may take to grow back to where it was left. */
const RESTORE_MS = 1500;

const SCROLLER = "absolute inset-0 overflow-y-auto overscroll-contain px-3 pt-[calc(env(safe-area-inset-top,0px)+4.5rem)]";
const GLASS = "border border-chrome-white/15 bg-chrome-white/12 shadow-[inset_0_1px_0_rgb(255_255_255/0.16)] backdrop-blur-xl";

/** Whether any row on the pages under `id` is marked as new. */
function hasNewRowUnder(id: IosPageId, fresh: ReadonlySet<string>): boolean {
  if (fresh.size === 0) return false;
  const pages = new Set(pagesUnder(id));
  return [...fresh].some((title) => {
    const at = pageOfRow(title as StringKey);
    return at !== null && pages.has(at);
  });
}

function NavigationRow({ row }: { row: LinkRow }) {
  const navigate = useNavigate();
  const { link, icon: Icon } = row;
  const fresh = useNewSettingsStore((state) => state.titles);
  const marked = "page" in link && hasNewRowUnder(link.page, fresh);
  const open = () => {
    if ("page" in link) navigate("/settings", { state: { page: link.page } satisfies SettingsRouteState });
    else if ("path" in link) navigate(link.path);
    else if ("action" in link) {
      if (link.action === "restartTutorial") {
        useTutorialStore.getState().start();
        navigate("/");
      }
    } else void openExternal(link.url);
  };
  return (
    <SettingItem
      title={getString(row.title)}
      description={row.summary && getString(row.summary)}
      icon={Icon && <Icon size={20} />}
      onSelect={open}
    >
      {marked && (
        <span role="img" aria-label={getString("settings_new_badge")} className="me-2 block h-1.5 w-1.5 rounded-full bg-primary" />
      )}
    </SettingItem>
  );
}

function SettingsCard({ card }: { card: Card }) {
  const { title, footer, rows = [], content: Content } = card;
  return (
    <section className="ios-settings-section space-y-2">
      {title && <h2 className="px-3 text-[13px] font-semibold text-primary">{getString(title)}</h2>}
      <div className="ios-settings-card">
        {Content && (
          <div data-setting-content>
            <Content />
          </div>
        )}
        {rows.map((row) =>
          isLink(row) ? (
            <div key={row.title} className="contents">
              <NavigationRow row={row} />
            </div>
          ) : (
            <div key={row} className="contents" data-setting-slot={row} />
          ),
        )}
      </div>
      {footer && <p className="px-3 text-xs leading-relaxed text-chrome-neutral-400">{getString(footer)}</p>}
    </section>
  );
}

/** One page: its cards, the rows moved into them, then the sections that bring cards of their own. */
function PageBody({ id }: { id: IosPageId }) {
  const { cards = [], sources = [], sections = [] } = IOS_PAGES[id];
  const cardsRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<ReadonlyMap<string, HTMLElement> | null>(null);
  useLayoutEffect(() => {
    const places = cardsRef.current?.querySelectorAll<HTMLElement>("[data-setting-slot]") ?? [];
    setSlots(new Map(Array.from(places, (place) => [place.dataset.settingSlot!, place])));
  }, []);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div ref={cardsRef} className="space-y-6 empty:hidden">
        {id === "home" && <TasteCard />}
        {cards.map((card, index) => (
          <SettingsCard key={card.title ?? index} card={card} />
        ))}
      </div>
      {sections.map((Section, index) => (
        <Section key={index} />
      ))}
      {slots && sources.length > 0 && (
        <RowSource slots={slots}>
          {sources.map((Source, index) => (
            <Source key={index} />
          ))}
        </RowSource>
      )}
    </div>
  );
}

function TasteCard() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      data-setting-title={getString("ios_page_taste")}
      onClick={() => navigate("/settings", { state: { page: "taste" } satisfies SettingsRouteState })}
      className="flex w-full items-center gap-3.5 rounded-3xl bg-linear-120 from-primary/25 to-surface-row to-65% px-5 py-4 text-start"
    >
      <BrainCircuit className="h-7 w-7 shrink-0 text-chrome-neutral-100" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-chrome-neutral-100">{getString("ios_page_taste")}</span>
        <span className="mt-0.5 block text-xs text-chrome-neutral-400">{getString("ios_page_taste_summary")}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-chrome-neutral-500 rtl:-scale-x-100" aria-hidden="true" />
    </button>
  );
}

function SearchResults({ results, onOpen }: { results: SettingEntry[]; onOpen: (entry: SettingEntry) => void }) {
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <SearchX className="h-8 w-8 text-chrome-neutral-500" aria-hidden="true" />
        <p className="text-sm text-chrome-neutral-400">{getString("settings_search_empty")}</p>
      </div>
    );
  }
  return (
    <div className="ios-settings-card mx-auto max-w-2xl">
      {results.map((entry) => (
        <button
          key={`${entry.category}:${entry.title}`}
          type="button"
          onClick={() => onOpen(entry)}
          className="flex w-full items-center gap-3 px-5 py-3.5 text-start"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-chrome-neutral-200">{getString(entry.title)}</span>
            {entry.summary && <span className="mt-0.5 block text-xs text-chrome-neutral-400">{getString(entry.summary)}</span>}
            <span className="mt-1 block text-xs text-primary">
              {searchPathOfRow(entry.title).map((title) => getString(title)).join(" › ") || getString("settings_title")}
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-chrome-neutral-500 rtl:-scale-x-100" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** Undoes iOS sliding the whole page up for the keyboard, which it also leaves so when the field is gone. */
function slideBack() {
  if ((window.visualViewport?.pageTop ?? 0) > 0 || window.scrollY > 0) window.scrollTo(0, 0);
}

/** A keyboard takes at least this much; less is the web view settling. */
const KEYBOARD_MIN_PX = 120;
const KEYBOARD_POLL_MS = 150;

/**
 * The part of the page above the keyboard, or null while it is down. To show a field near the bottom,
 * iOS slides the whole page up under the status bar, bar and all. Filling just the part in view brings
 * the field above the keyboard by itself, so the page is put back; `top` is what iOS still holds on to.
 */
function useAreaAboveKeyboard(): { top: number; height: number } | null {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    // iOS counts its bar with the check mark as part of the keyboard at first and then sometimes not,
    // while it still covers the page: the least height seen since the keyboard came up is the true one.
    let least = Number.POSITIVE_INFINITY;
    const measure = () => {
      const full = document.documentElement.clientHeight;
      const up = full - viewport.height > KEYBOARD_MIN_PX;
      slideBack();
      least = up ? Math.min(least, Math.round(viewport.height)) : Number.POSITIVE_INFINITY;
      setArea((before) => {
        if (!up) return null;
        const next = { top: Math.round(viewport.pageTop), height: least };
        return before?.top === next.top && before.height === next.height ? before : next;
      });
    };
    measure();
    // iOS slides the page at its own moment after a field is tapped, and not always with an event.
    let timer = 0;
    const follow = () => {
      window.clearInterval(timer);
      timer = window.setInterval(measure, KEYBOARD_POLL_MS);
    };
    const rest = () => window.clearInterval(timer);
    document.addEventListener("focusin", follow);
    document.addEventListener("focusout", rest);
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    window.addEventListener("scroll", measure);
    return () => {
      rest();
      document.removeEventListener("focusin", follow);
      document.removeEventListener("focusout", rest);
      slideBack();
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
      window.removeEventListener("scroll", measure);
    };
  }, []);
  return area;
}

/** Fallback height of the search bar and breathing gap for the floating video PiP above it. */
const SEARCH_BAR_FALLBACK_HEIGHT_PX = 48;
const SEARCH_BAR_PIP_GAP_PX = 8;

/** The search field floating over the end of the home page. */
function SearchPill({ aboveKeyboard }: { aboveKeyboard: boolean }) {
  const query = useSettingsSearchStore((state) => state.query);
  const setQuery = useSettingsSearchStore((state) => state.setQuery);
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = barRef.current;
    if (!element) return;
    const { style } = document.documentElement;
    let published = "";
    const sync = () => {
      const gap = Number.parseFloat(getComputedStyle(element).bottom) || 0;
      const height = element.offsetHeight || SEARCH_BAR_FALLBACK_HEIGHT_PX;
      const next = `${Math.round(gap + height + SEARCH_BAR_PIP_GAP_PX)}px`;
      if (next === published) return;
      published = next;
      style.setProperty(PAGE_BAR_HEIGHT_VAR, next);
      window.dispatchEvent(new Event("resize"));
    };
    sync();
    window.addEventListener("resize", sync);
    const observer =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(sync);
    observer?.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("resize", sync);
      observer?.disconnect();
      style.removeProperty(PAGE_BAR_HEIGHT_VAR);
      window.dispatchEvent(new Event("resize"));
    };
  }, [aboveKeyboard]);
  return (
    <div
      ref={barRef}
      className={`pointer-events-none absolute inset-x-0 z-20 px-4 ${
        aboveKeyboard ? "bottom-2" : "bottom-[max(var(--app-bottom-inset,0px),env(safe-area-inset-bottom,0px)+0.5rem)]"
      }`}
    >
      <label className={`pointer-events-auto mx-auto flex h-12 max-w-2xl items-center gap-2.5 rounded-full px-4 ${GLASS} bg-surface-container-highest/70 backdrop-saturate-150`}>
        <Search className="h-5 w-5 shrink-0 text-chrome-neutral-300" aria-hidden="true" />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoCorrect="off"
          autoCapitalize="none"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          placeholder={getString("settings_search_placeholder")}
          aria-label={getString("settings_search_placeholder")}
          className="min-w-0 flex-1 bg-transparent text-base text-chrome-neutral-100 outline-none placeholder:text-chrome-neutral-400"
        />
        {query && (
          <button
            type="button"
            aria-label={getString("clear")}
            onClick={() => setQuery("")}
            className="-me-2 grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-300"
          >
            <X size={18} />
          </button>
        )}
      </label>
    </div>
  );
}

/** Marks the settings that came with an update, as upstream's own Settings does. */
function useNewSettingMarks(entries: SettingEntry[]) {
  const marks = useAppSettingsStore((state) => state.values[SETTINGS.HIGHLIGHT_NEW_SETTINGS] === "true");
  const days = Number(useAppSettingsStore((state) => state.values[SETTINGS.HIGHLIGHT_NEW_SETTINGS_DAYS]) || 7);
  useEffect(() => {
    useNewSettingsStore.getState().refresh(marks, days, entries);
  }, [marks, days, entries]);
}

/**
 * Settings on iOS: the pages of Flow for Android, under a full-width glass bar the content scrolls
 * behind. Every page is a step in the app's history, so the system's back swipe works too.
 */
export function IosSettings() {
  const navigate = useNavigate();
  const location = useLocation();
  const returning = useNavigationType() === "POP";
  const { page, settingsCategory, row } = (location.state ?? {}) as SettingsRouteState;
  const id: IosPageId = page && page in IOS_PAGES ? page : settingsCategory ? PAGE_OF_CATEGORY[settingsCategory] : "home";
  const scroller = useRef<HTMLDivElement>(null);
  const query = useDebounce(useSettingsSearchStore((state) => state.query), 120);
  const entries = useMemo(iosEntries, []);
  const results = useMemo(() => searchIosSettings(query, entries), [query, entries]);
  const searching = id === "home" && query.trim().length > 0;
  const visible = useAreaAboveKeyboard();
  useNewSettingMarks(entries);
  usePageEnterMotion(scroller, id, true, returning ? -1 : 0);

  useEffect(() => () => useSettingsSearchStore.getState().clearQuery(), []);

  // Results start at the top, whatever part of the page was in view; clearing the search returns to it.
  const searchingRef = useRef(false);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || (!searching && !searchingRef.current)) return;
    searchingRef.current = searching;
    element.scrollTop = searching ? 0 : (scrollPositions.get(id) ?? 0);
  }, [searching, results, id]);

  // After the rows have moved into place, which gives the page its height.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const target = returning ? (scrollPositions.get(id) ?? 0) : 0;
    element.scrollTop = target;
    // A page opened afresh starts over, so a later Back to it must not find where an earlier visit was.
    scrollPositions.set(id, target);
    // Rows that wait for the backend make the page longer a moment later, and with it the place reachable.
    let restoring = element.scrollTop < target;
    const observer = new ResizeObserver(() => {
      if (!restoring) return;
      element.scrollTop = target;
      restoring = element.scrollTop < target;
    });
    if (restoring && element.firstElementChild) observer.observe(element.firstElementChild);
    const settled = window.setTimeout(() => {
      restoring = false;
    }, RESTORE_MS);
    const remember = () => {
      if (!restoring && !searchingRef.current) scrollPositions.set(id, element.scrollTop);
    };
    element.addEventListener("scroll", remember, { passive: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(settled);
      element.removeEventListener("scroll", remember);
    };
  }, [id, returning]);

  useEffect(() => {
    if (!row?.length || returning) return;
    // Some rows wait for the backend; the first that is there by then is shown.
    const timer = window.setTimeout(() => {
      const titles = row.map((title) => getString(title));
      const present = titles.filter((title) => hasSettingRow(scroller.current, title));
      if (present.length > 0) highlightSettingRow(scroller.current, present);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [row, returning, location.key]);

  const openResult = (entry: SettingEntry) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    useSettingsSearchStore.getState().clearQuery();
    const linked = linkOfRow(entry.title);
    if (linked) {
      if ("page" in linked.link) navigate("/settings", { state: { page: linked.link.page } satisfies SettingsRouteState });
      else if ("path" in linked.link) navigate(linked.link.path);
      else if ("action" in linked.link) {
        if (linked.link.action === "restartTutorial") {
          useTutorialStore.getState().start();
          navigate("/");
        }
      } else void openExternal(linked.link.url);
      return;
    }
    const chain = iosRevealChain(entry);
    const state: SettingsRouteState = {
      page: pageOfRow(entry.title) ?? "home",
      row: chain.map((step) => step.title),
    };
    navigate("/settings", { state });
  };

  const goBack = () => {
    if (canGoBack()) navigate(-1);
    else navigate(id === "home" ? "/" : "/settings", { replace: true });
  };

  return (
    <div
      className={`relative min-h-0 bg-background ${visible ? "flex-none" : "flex-1"}`}
      style={visible ? { height: visible.height, transform: `translateY(${visible.top}px)` } : undefined}
      data-ios-settings={id}
    >
      <div
        ref={scroller}
        key={id}
        className={`${SCROLLER} ${id === "home" ? "pb-[calc(max(var(--app-bottom-inset,0px),env(safe-area-inset-bottom,0px))+4.75rem)]" : "pb-app-chrome"}`}
      >
        {/* Out of sight rather than gone while searching, so the page keeps its place. */}
        <div hidden={searching}>
          <PageBody id={id} />
        </div>
        {searching && <SearchResults results={results} onOpen={openResult} />}
      </div>

      <header className="absolute inset-x-0 top-0 z-20 border-b border-chrome-white/12 bg-surface-container-low/60 pt-[env(safe-area-inset-top,0px)] backdrop-blur-[9px] backdrop-saturate-150">
        <div className="relative grid h-14 place-items-center px-16">
          <button
            type="button"
            aria-label={getString("topbar_back")}
            onClick={goBack}
            className={`absolute start-3 top-1.5 grid h-11 w-11 place-items-center rounded-full text-chrome-neutral-100 active:scale-95 ${GLASS}`}
          >
            <ChevronLeft className="h-6 w-6 rtl:-scale-x-100" strokeWidth={2.2} />
          </button>
          <h1 className="max-w-full truncate text-[17px] font-bold text-chrome-neutral-100">{getString(IOS_PAGES[id].title)}</h1>
        </div>
      </header>

      {id === "home" && <SearchPill aboveKeyboard={visible !== null} />}
    </div>
  );
}

import { getString } from "./i18n/index";
import type { PersonSummary, TitleSummary } from "./api/titles";
import type { SearchSuggestion, SuggestionEntity } from "../types/video";
import type { YTItem } from "../types/music";
import type { SearchHistoryEntry } from "../store/useSearchHistoryStore";
import type { SearchFilterState } from "./searchFilterState";
import { parseYoutubeUrl, routeForYoutubeUrl, type ParsedYoutubeUrl } from "./youtubeUrl";
import { joinIsolated } from "./direction";

export const HISTORY_WHEN_EMPTY = 8;
export const HISTORY_WHEN_TYPING = 3;
export const MAX_QUERY_ROWS = 7;
export const MAX_MUSIC_ROWS = 5;

/** The music kinds a suggestion can open directly. */
export type SuggestedMusicItem = Extract<YTItem, { type: "song" | "album" | "artist" | "playlist" }>;

export type SuggestionRow =
  | { kind: "history"; key: string; query: string; filters?: SearchFilterState }
  /** "Show all": the rest of the history, under an empty box. */
  | { kind: "more"; key: string; count: number }
  /** A pasted link Flow opens directly. */
  | { kind: "link"; key: string; parsed: ParsedYoutubeUrl }
  | { kind: "query"; key: string; text: string; entity: SuggestionEntity | null }
  | { kind: "music"; key: string; item: SuggestedMusicItem }
  /** Movies & TV scope: a movie or show, or a person, from TMDB. */
  | { kind: "title"; key: string; title: TitleSummary }
  | { kind: "person"; key: string; person: PersonSummary };

export interface SuggestionColumns {
  /** History and text suggestions. */
  main: SuggestionRow[];
  /** YouTube Music songs, videos, artists and albums, opened directly. */
  side: SuggestionRow[];
}

// Spacing and case never make two queries different: "lofi  girl" and "Lofi girl" are one row.
const lower = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

/** Past searches containing `query`, those starting with it first. */
export function matchHistory(entries: SearchHistoryEntry[], query: string, limit: number): string[] {
  const q = lower(query);
  if (!q) return entries.slice(0, limit).map((entry) => entry.query);
  const matches = entries.map((entry) => entry.query).filter((past) => lower(past).includes(q) && lower(past) !== q);
  const prefixed = matches.filter((past) => lower(past).startsWith(q));
  return [...prefixed, ...matches.filter((past) => !lower(past).startsWith(q))].slice(0, limit);
}

function isSuggestedMusicItem(item: YTItem): item is SuggestedMusicItem {
  return item.type === "song" || item.type === "album" || item.type === "artist" || item.type === "playlist";
}

export function musicItemKey(item: SuggestedMusicItem): string {
  switch (item.type) {
    case "song":
      return `song:${item.videoId ?? item.id}`;
    case "album":
      return `album:${item.browseId}`;
    case "artist":
      return `artist:${item.id}`;
    case "playlist":
      return `playlist:${item.id}`;
  }
}

export function buildSuggestionColumns({
  query,
  history,
  suggestions,
  musicItems,
  isHiddenSong,
  allHistory = false,
}: {
  query: string;
  history: SearchHistoryEntry[];
  /** Lists every past search under an empty box, after "Show all". */
  allHistory?: boolean;
  suggestions: SearchSuggestion[];
  musicItems: YTItem[];
  isHiddenSong?: (item: Extract<YTItem, { type: "song" }>) => boolean;
}): SuggestionColumns {
  const q = query.trim();
  const filtersOf = new Map(history.map((entry) => [entry.query, entry.filters]));
  const historyRow = (past: string): SuggestionRow => ({ kind: "history", key: `history:${past}`, query: past, filters: filtersOf.get(past) });
  if (!q) {
    const main = matchHistory(history, "", allHistory ? history.length : HISTORY_WHEN_EMPTY).map(historyRow);
    if (main.length < history.length) main.push({ kind: "more", key: "history:more", count: history.length });
    return { main, side: [] };
  }

  const link = linkSuggestion(q);
  if (link) return { main: [link, { kind: "query", key: `query:${q}`, text: q, entity: null }], side: [] };

  const pastQueries = matchHistory(history, q, HISTORY_WHEN_TYPING);
  const shown = new Set(pastQueries.map(lower));
  const main: SuggestionRow[] = pastQueries.map(historyRow);
  for (const suggestion of suggestions) {
    if (main.length >= pastQueries.length + MAX_QUERY_ROWS) break;
    if (shown.has(lower(suggestion.text))) continue;
    shown.add(lower(suggestion.text));
    main.push({ kind: "query", key: `query:${suggestion.text}`, text: suggestion.text, entity: suggestion.entity });
  }

  const seen = new Set<string>();
  const side: SuggestionRow[] = [];
  for (const item of musicItems) {
    if (side.length >= MAX_MUSIC_ROWS) break;
    if (!isSuggestedMusicItem(item)) continue;
    if (item.type === "song" && isHiddenSong?.(item)) continue;
    const key = musicItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    side.push({ kind: "music", key, item });
  }
  return { main, side };
}

/** Splits a suggestion into what was typed and the completion, which is drawn bold. */
export function splitCompletion(text: string, query: string): { typed: string; completion: string } {
  const q = query.trimStart();
  if (q && text.toLowerCase().startsWith(q.toLowerCase())) {
    return { typed: text.slice(0, q.length), completion: text.slice(q.length) };
  }
  return { typed: "", completion: text };
}

const isVideoType = (type: string | null) => !!type && type !== "MUSIC_VIDEO_TYPE_ATV";

/** "Song · The Weeknd", "Album · The Weeknd · 2020", "Artist". */
export function musicItemSubtitle(item: SuggestedMusicItem): string {
  const parts: string[] = [];
  switch (item.type) {
    case "song": {
      const kind = getString(isVideoType(item.musicVideoType) ? "search_kind_video" : "search_kind_song");
      parts.push(kind);
      // A video with no uploader in its byline ("Video • 6.1M views") reads its type label as the artist.
      parts.push(item.artists.map((artist) => artist.name).filter((name) => lower(name) !== lower(kind)).join(", "));
      if (item.viewsText) parts.push(item.viewsText);
      break;
    }
    case "album":
      parts.push(getString("search_kind_album"));
      parts.push((item.artists ?? []).map((artist) => artist.name).join(", "));
      if (item.year) parts.push(String(item.year));
      break;
    case "artist":
      parts.push(getString(item.isProfile ? "search_kind_profile" : "search_kind_artist"));
      if (item.audienceText) parts.push(item.audienceText);
      break;
    case "playlist":
      parts.push(getString("search_kind_playlist"));
      if (item.author?.name) parts.push(item.author.name);
      break;
  }
  return joinIsolated(parts, " · ");
}

/** How a music suggestion's picture is cropped. */
export function musicItemShape(item: SuggestedMusicItem): "circle" | "square" | "wide" {
  if (item.type === "artist") return "circle";
  if (item.type === "song" && isVideoType(item.musicVideoType)) return "wide";
  return "square";
}

export function musicItemImage(item: SuggestedMusicItem): string | null {
  return item.thumbnail || null;
}

// Only text that is plainly a web address, so a search such as "node.js/express" draws no warning.
const URL_LIKE = /^(https?:\/\/|www\.)\S+$/i;

/** A YouTube or YouTube Music link Flow can open, as a suggestion row. */
export function linkSuggestion(text: string): SuggestionRow | null {
  const parsed = parseYoutubeUrl(text);
  if (!parsed) return null;
  if (parsed.kind !== "resolveChannel" && !routeForYoutubeUrl(parsed)) return null;
  return { kind: "link", key: "link", parsed };
}

/** Text that looks like a web address Flow can't open, so Enter will only search for it. */
export function isUnsupportedLink(text: string): boolean {
  const q = text.trim();
  return URL_LIKE.test(q) && !linkSuggestion(q);
}

/** What opening a pasted link does, for its suggestion row. */
export function linkLabel(parsed: ParsedYoutubeUrl): string {
  switch (parsed.kind) {
    case "video":
      return getString("search_link_open_video");
    case "short":
      return getString("search_link_open_short");
    case "playlist":
    case "musicPlaylist":
      return getString("search_link_open_playlist");
    case "musicAlbum":
      return getString("search_link_open_album");
    case "musicArtist":
      return getString("search_action_open_artist");
    case "channel":
    case "resolveChannel":
      return getString("search_link_open_channel");
  }
}

/** The side column in the Movies & TV scope: titles, then people. */
export function titleSideRows(titles: TitleSummary[], people: PersonSummary[]): SuggestionRow[] {
  return [
    ...titles.map((title): SuggestionRow => ({ kind: "title", key: `title:${title.id}`, title })),
    ...people.map((person): SuggestionRow => ({ kind: "person", key: `person:${person.id}`, person })),
  ];
}

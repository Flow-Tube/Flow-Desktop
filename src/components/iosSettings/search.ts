import type { StringKey } from "../../lib/i18n/index";
import { getString } from "../../lib/i18n/index";
import { MUSIC_HOME_SHELVES } from "../../lib/musicHomeShelves";
import { foldForSearch } from "../../lib/musicVideoMatching";
import {
  SETTINGS_CATEGORY_LABELS,
  availableSettings,
  revealChain,
  type SettingEntry,
  type SettingsCategory,
} from "../../lib/settings/settingsIndex";
import { IOS_PAGES, NOT_ON_IOS, type IosPageId, type LinkRow } from "./pages";

/** The rows only iOS has (DeviceRows.tsx, CodecChoice.tsx), for search and for the dots on new settings. */
export const IOS_SETTINGS: SettingEntry[] = [
  { title: "ios_deep_flow_on_search", summary: "ios_deep_flow_on_search_summary", keywords: ["incognito", "search"], category: "privacy" },
  { title: "ios_discovery_appetite", summary: "ios_discovery_appetite_summary", keywords: ["exploration", "focused", "balanced", "exploratory", "recommendations"], category: "taste" },
  { title: "scrobbling_deep_flow", summary: "scrobbling_deep_flow_summary", keywords: ["last.fm", "listenbrainz"], category: "privacy" },
  { title: "ios_loading_animation", summary: "ios_loading_animation_summary", keywords: ["spinner", "dots", "pulse", "sweep", "indicator"], category: "appearance" },
  { title: "ios_scrolling_text", summary: "ios_scrolling_text_summary", keywords: ["marquee", "titles", "ticker"], category: "appearance" },
  { title: "ios_haptics", summary: "ios_haptics_summary", keywords: ["haptics", "haptic feedback", "touch"], category: "appearance" },
  { title: "ios_translate_with", summary: "ios_translate_with_summary", keywords: ["translation", "google", "lingva", "libretranslate", "comments", "titles"], category: "language" },
  { title: "ios_translate_to", summary: "ios_translate_to_summary", keywords: ["translation", "language", "comments", "titles"], category: "language" },
  { title: "ios_card_feedback", summary: "ios_card_feedback_summary", keywords: ["thumbs", "recommendations"], category: "appearance" },
  { title: "ios_playlist_card_color", summary: "ios_playlist_card_color_summary", keywords: ["artwork", "soft", "theme", "playlists", "cards", "colour"], category: "appearance" },
  { title: "ios_thumbnail_size", summary: "ios_thumbnail_size_summary", keywords: ["compact", "list", "rows"], category: "appearance" },
  { title: "ios_tab_home", summary: "ios_tab_home_summary", keywords: ["tabs", "hide", "home", "startseite", "ausblenden", "navigation"], category: "appearance" },
  { title: "ios_tab_shorts", summary: "ios_tab_shorts_summary", keywords: ["tabs", "hide", "show", "shorts", "ausblenden", "einblenden", "navigation"], category: "appearance" },
  { title: "ios_tab_subscriptions", summary: "ios_tab_subscriptions_summary", keywords: ["tabs", "hide", "subscriptions", "subs", "abos", "ausblenden", "navigation"], category: "appearance" },
  { title: "ios_tab_library", summary: "ios_tab_library_summary", keywords: ["tabs", "hide", "library", "mediathek", "ausblenden", "navigation"], category: "appearance" },
  { title: "ios_tab_labels", summary: "ios_tab_labels_summary", keywords: ["names", "icons"], category: "appearance" },
  {
    title: "ios_hide_nav_on_scroll",
    summary: "ios_hide_nav_on_scroll_summary",
    keywords: ["bottom bar", "tab bar", "fixed", "sticky", "pin", "scroll", "unten", "fix", "bleibt", "leiste"],
    category: "appearance",
  },
  { title: "ios_grouped_quality", summary: "ios_grouped_quality_summary", keywords: ["codec", "chips"], category: "player" },
  {
    title: "ios_downloaded_playback",
    summary: "ios_downloaded_playback_summary",
    keywords: ["offline", "downloaded", "download", "stream", "streaming", "local", "heruntergeladen", "wiedergabe"],
    category: "player",
  },
  { title: "ios_tilt_fullscreen", summary: "ios_tilt_fullscreen_summary", keywords: ["rotate", "landscape", "sideways"], category: "player" },
  { title: "ios_brightness_gesture", summary: "ios_brightness_gesture_summary", keywords: ["swipe"], category: "player" },
  { title: "ios_volume_gesture", summary: "ios_volume_gesture_summary", keywords: ["swipe"], category: "player" },
  { title: "ios_pinch_zoom", summary: "ios_pinch_zoom_summary", keywords: ["zoom", "fill", "crop", "two fingers"], category: "player" },
  { title: "ios_carplay_audio_only", summary: "ios_carplay_audio_only_summary", keywords: ["car", "listen", "headphones", "background"], category: "player" },
  { title: "ios_resume_rewind", summary: "ios_resume_rewind_summary", keywords: ["pause", "back", "context"], category: "player" },
  { title: "ios_resume_rewind_min_pause", summary: "ios_resume_rewind_min_pause_summary", keywords: ["pause", "rewind"], category: "player" },
  { title: "ios_sponsorblock_starts_off", summary: "ios_sponsorblock_starts_off_summary", keywords: ["sponsorblock", "skip"], category: "extensions" },
  { title: "ios_dearrow_titles_only", summary: "ios_dearrow_titles_only_summary", keywords: ["dearrow", "clickbait", "thumbnails"], category: "extensions" },
  { title: "ios_hide_members_only", summary: "ios_hide_members_only_summary", keywords: ["members", "paid", "join"], category: "content" },
  { title: "ios_song_gap", summary: "ios_song_gap_summary", keywords: ["silence", "gap", "between"], category: "music" },
  { title: "ios_fade_on_pause", summary: "ios_fade_on_pause_summary", keywords: ["volume", "resume"], category: "music" },
  { title: "ios_radio_similar", summary: "ios_radio_similar_summary", keywords: ["listenbrainz", "endless radio", "autoplay"], category: "music" },
  { title: "ios_player_lyric_line", summary: "ios_player_lyric_line_summary", keywords: ["karaoke", "sung line"], category: "lyrics" },
  { title: "ios_lyrics_color", summary: "ios_lyrics_color_summary", keywords: ["colour", "color", "artwork", "controls", "neutral"], category: "lyrics" },
  { title: "ios_colored_song_title", summary: "ios_colored_song_title_summary", keywords: ["colour", "color", "title", "accent"], category: "appearance" },
  { title: "ios_music_video_covers", summary: "ios_music_video_covers_summary", keywords: ["motion", "canvas", "animated"], category: "appearance" },
  { title: "ios_home_autoplay", summary: "ios_home_autoplay_summary", keywords: ["feed", "preview", "muted", "inline"], category: "content" },
  { title: "ios_bar_colours", summary: "ios_bar_colours_summary", keywords: ["tab bar", "accent", "cover"], category: "appearance" },
  { title: "ios_quality_wifi", summary: "ios_quality_wifi_summary", keywords: ["resolution", "1080p", "4k", "hd", "video"], category: "quality" },
  { title: "ios_quality_mobile", keywords: ["cellular", "resolution", "data usage", "5g", "lte", "video"], category: "quality" },
  { title: "ios_quality_remember", summary: "ios_quality_remember_summary", category: "quality" },
  { title: "ios_quality_lower_small", summary: "ios_quality_lower_small_summary", keywords: ["pip"], category: "quality" },
  { title: "ios_quality_limit_fps", summary: "ios_quality_limit_fps_summary", keywords: ["60 fps", "frame rate", "battery"], category: "quality" },
  { title: "ios_quality_sizes", summary: "ios_quality_sizes_summary", keywords: ["megabytes", "data usage"], category: "quality" },
  { title: "ios_section_video_codec", keywords: ["h264", "avc", "vp9", "av1", "hardware decoding"], category: "quality" },
  { title: "ios_codec_fallback", summary: "ios_codec_fallback_summary", keywords: ["h264", "vp9"], category: "quality" },
  { title: "ios_shorts_quality_wifi", keywords: ["resolution"], category: "quality" },
  { title: "ios_shorts_quality_mobile", keywords: ["cellular", "resolution"], category: "quality" },
  { title: "ios_download_ask", summary: "ios_download_ask_summary", category: "downloads" },
  { title: "ios_download_wifi_only", summary: "ios_download_wifi_only_summary", keywords: ["cellular", "mobile data"], category: "downloads" },
  { title: "ios_screen_time_reminders", summary: "ios_screen_time_reminders_summary", keywords: ["break", "bedtime"], category: "subscriptions" },
  { title: "ios_system_notifications", summary: "ios_system_notifications_summary", keywords: ["ios settings"], category: "subscriptions" },
  { title: "ios_daily_limit", summary: "ios_daily_limit_summary", keywords: ["screen time", "parental"], category: "wellbeing" },
  { title: "ios_daily_limit_time", under: "ios_daily_limit", category: "wellbeing" },
  { title: "ios_app_lock", summary: "ios_app_lock_summary", keywords: ["face id", "touch id", "passcode", "security"], category: "privacy" },
  { title: "ios_app_lock_after", summary: "ios_app_lock_after_summary", keywords: ["face id"], category: "privacy" },
  { title: "ios_app_lock_hide", summary: "ios_app_lock_hide_summary", keywords: ["privacy", "recent apps"], category: "privacy" },
  { title: "ios_device_info", keywords: ["model", "ios version", "codec"], category: "about" },
  { title: "ios_auto_update_check", summary: "ios_auto_update_check_summary", keywords: ["update", "release", "latest version", "notify"], category: "about" },
  {
    title: "ios_shorts_allowed_channels",
    summary: "ios_shorts_allowed_channels_summary",
    keywords: ["shorts", "ban", "block", "whitelist", "allow", "channels", "bannen", "freischalten", "kanäle"],
    category: "content",
  },
];

/** Extra keywords for iOS Settings pages and navigation links (Sync devices, Backup, etc.). */
const LINK_KEYWORDS: Partial<Record<StringKey, readonly string[]>> = {
  ios_tutorial_restart: ["tutorial", "tour", "guide", "onboarding", "arrows", "help", "pfeile", "anleitung", "hilfe", "einführung"],
  ios_page_sync: ["sync", "devices", "pair", "pairing", "qr", "server", "group", "lan", "play on", "handoff", "linked"],
  ios_page_taste: ["taste", "recommendations", "algorithm", "flowneuro", "musicbrain", "recap", "interests"],
  ios_page_topics: ["topics", "interests", "blocked", "recommendations", "categories"],
  settings_appearance: ["appearance", "theme", "colors", "dark", "light", "layout", "icons"],
  ios_page_theme: ["theme", "dark", "light", "colors", "palette", "oled", "black"],
  settings_app_icon: ["icon", "home screen", "app icon", "logo"],
  ios_page_navbar: ["navigation", "tabs", "bottom bar", "tab bar", "fixed", "scroll", "unten", "fix", "leiste"],
  settings_group_player_appearance: ["player", "controls", "ambient", "glow", "overlay"],
  settings_language_region: ["language", "region", "country", "translate", "locale"],
  ios_page_playback: ["playback", "player", "autoplay", "speed", "gestures", "pip", "picture in picture", "subtitles", "captions", "lyrics"],
  ios_page_watch_buttons: ["like", "listen", "share", "save", "download", "note", "watched", "order"],
  ios_page_carplay: ["carplay", "car", "widget", "widgets", "home screen", "siri", "audio only"],
  ios_page_buffer: ["buffer", "buffering", "preload", "stutter"],
  player_menu_quality: ["quality", "resolution", "1080p", "4k", "codec", "h264", "vp9", "av1", "fps", "wifi", "cellular"],
  ios_page_content: ["feeds", "home", "subscriptions", "shorts", "music", "library", "notes", "comments"],
  extensions_integrations: ["integrations", "extensions", "sponsorblock", "dearrow", "ryd", "dislikes", "scrobbling", "last.fm", "ai"],
  ios_page_sponsorblock: ["sponsorblock", "skip", "sponsor", "intro", "outro", "segments"],
  ios_page_scrobbling: ["scrobbling", "last.fm", "listenbrainz", "music"],
  ios_page_aicontent: ["ai", "slop", "generated", "channels", "label", "hide"],
  settings_profiles: ["profiles", "account", "switch", "user"],
  ios_page_backup: ["backup", "restore", "export", "import", "save", "data"],
  settings_history_privacy: ["history", "privacy", "watch history", "search history", "clear"],
  ios_page_downloads: ["downloads", "offline", "storage", "cache", "local media"],
  settings_group_cache: ["cache", "storage", "clear", "artwork", "lyrics"],
  settings_group_notifications: ["notifications", "alerts", "reminders", "subscriptions"],
  ios_page_network: ["network", "proxy", "connection", "wifi"],
  ios_page_wellbeing: ["wellbeing", "screen time", "daily limit", "break", "bedtime", "sleep"],
  ios_page_security: ["security", "lock", "app lock", "face id", "touch id", "passcode", "biometric"],
  ios_page_about: ["about", "version", "changelog", "license", "device info"],
  ios_page_diagnostics: ["diagnostics", "logs", "debug", "export logs", "troubleshoot"],
  settings_check_for_updates: ["updates", "release", "version", "github", "ipa"],
  ios_page_support: ["support", "donate", "help", "feedback"],
};

const CATEGORY_OF_PAGE: Record<IosPageId, SettingsCategory> = {
  home: "data",
  taste: "taste",
  topics: "taste",
  appearance: "appearance",
  theme: "appearance",
  appicon: "appearance",
  navbar: "appearance",
  playerlook: "appearance",
  language: "language",
  playback: "player",
  lyricsproviders: "lyrics",
  buffer: "player",
  carplay: "player",
  watchbuttons: "player",
  quality: "quality",
  content: "content",
  musichome: "music",
  libraryhome: "content",
  titles: "content",
  integrations: "extensions",
  sponsorblock: "extensions",
  aicontent: "extensions",
  scrobbling: "extensions",
  profiles: "profiles",
  backup: "data",
  history: "privacy",
  downloads: "downloads",
  localmedia: "downloads",
  cache: "downloads",
  notifications: "subscriptions",
  network: "network",
  wellbeing: "wellbeing",
  security: "privacy",
  about: "about",
};

/** What the pages' own sections hold, which no card lists. */
const IN_SECTIONS: Partial<Record<IosPageId, RegExp>> = {
  taste: /^(ios_discovery_appetite|recap_title|taste_groups_title|taste_remembered_title|taste_hidden_channels|taste_(export|import|reset)_music)$/,
  topics: /^taste_(add_interest|current_interests|browse_interests|block_topic|current_blocked|quick_block)$/,
  theme: /^theme_(presets|variant|custom)$/,
  appicon: /^settings_app_icon$/,
  libraryhome: /^settings_group_library_sections$/,
  titles: /^(settings_titles_|titles_)/,
  aicontent: /^ai_/,
  scrobbling: /^scrobbling_import$/,
  profiles: /^profiles_/,
  localmedia: /^settings_local_media_/,
  cache: /^settings_(cache_|lyrics_cache$)/,
  about: /^(settings_version|about_changelog|about_notices|ios_device_info|ios_auto_update_check|ios_update_latest_version)$/,
};

export const isLink = (row: StringKey | LinkRow): row is LinkRow => typeof row !== "string";

const PAGE_IDS = Object.keys(IOS_PAGES) as IosPageId[];

interface IndexedLink {
  row: LinkRow;
  parentPage: IosPageId;
  sectionTitle?: StringKey;
}

const PAGE_OF = new Map<string, IosPageId>();
const SECTION_OF = new Map<string, StringKey>();
const LINK_BY_TITLE = new Map<StringKey, IndexedLink>();

// TasteCard sits at the top of Settings home outside `cards`.
const TASTE_LINK: LinkRow = {
  link: { page: "taste" },
  title: "ios_page_taste",
  summary: "ios_page_taste_summary",
};
PAGE_OF.set(TASTE_LINK.title, "taste");
LINK_BY_TITLE.set(TASTE_LINK.title, { row: TASTE_LINK, parentPage: "home" });

for (const id of PAGE_IDS) {
  for (const card of IOS_PAGES[id].cards ?? []) {
    for (const row of card.rows ?? []) {
      if (!isLink(row)) {
        PAGE_OF.set(row, id);
        if (card.title) SECTION_OF.set(row, card.title);
      } else {
        if (!("page" in row.link)) PAGE_OF.set(row.title, id);
        else if (!PAGE_OF.has(row.title)) PAGE_OF.set(row.title, id);
        if (card.title && !SECTION_OF.has(row.title)) SECTION_OF.set(row.title, card.title);
        if (!LINK_BY_TITLE.has(row.title)) {
          LINK_BY_TITLE.set(row.title, { row, parentPage: id, sectionTitle: card.title });
        }
      }
    }
  }
}
for (const shelf of MUSIC_HOME_SHELVES) PAGE_OF.set(shelf.title, "musichome");
PAGE_OF.set("ios_section_video_codec", "quality");
PAGE_OF.set("settings_app_icon", "appicon");
PAGE_OF.set("ios_shorts_allowed_channels", "content");

/** The page that shows the row titled `title`, or null when iOS has none. */
export function pageOfRow(title: StringKey): IosPageId | null {
  return PAGE_OF.get(title) ?? PAGE_IDS.find((id) => IN_SECTIONS[id]?.test(title)) ?? null;
}

/** The navigation link for a page/route/URL search result, or null for an inline setting row. */
export function linkOfRow(title: StringKey): LinkRow | null {
  return LINK_BY_TITLE.get(title)?.row ?? null;
}

/** Breadcrumb path shown under a search result. */
export function searchPathOfRow(title: StringKey): StringKey[] {
  const link = LINK_BY_TITLE.get(title);
  if (link) return pagePath(link.parentPage);
  return pagePath(pageOfRow(title) ?? "home");
}

/** Navigation pages and linked screens as searchable entries. */
function iosLinkEntries(): SettingEntry[] {
  const entries: SettingEntry[] = [];
  for (const { row, parentPage } of LINK_BY_TITLE.values()) {
    const targetPage = "page" in row.link ? row.link.page : parentPage;
    entries.push({
      title: row.title,
      summary: row.summary,
      keywords: [...(LINK_KEYWORDS[row.title] ?? [])],
      category: CATEGORY_OF_PAGE[targetPage] ?? "data",
    });
  }
  return entries;
}

/** Every row and navigation page the iOS Settings screens show, upstream's and ours. */
export const iosEntries = (): SettingEntry[] => {
  const seen = new Set<StringKey>();
  const combined: SettingEntry[] = [];
  const add = (entry: SettingEntry) => {
    if (seen.has(entry.title)) return;
    seen.add(entry.title);
    combined.push(entry);
  };
  for (const entry of iosLinkEntries()) add(entry);
  for (const entry of availableSettings({ portable: false })) {
    if (!NOT_ON_IOS.has(entry.title) && pageOfRow(entry.title)) add(entry);
  }
  for (const entry of IOS_SETTINGS) add(entry);
  return combined;
};

/** The row, then the rows that reveal it. Upstream's chain can name a row iOS has under another title. */
export const iosRevealChain = (entry: SettingEntry): SettingEntry[] => {
  const own = IOS_SETTINGS.find((candidate) => candidate.title === entry.under);
  return own ? [entry, own] : revealChain(entry).filter((step) => pageOfRow(step.title));
};

/** The titles of the pages from the top down to `id`, without Settings itself. */
export function pagePath(id: IosPageId): StringKey[] {
  const path: StringKey[] = [];
  for (let at: IosPageId | undefined = id; at && at !== "home"; at = IOS_PAGES[at].parent) path.unshift(IOS_PAGES[at].title);
  return path;
}

/** The pages under `id`, itself included. */
export function pagesUnder(id: IosPageId): IosPageId[] {
  return PAGE_IDS.filter((candidate) => {
    for (let at: IosPageId | undefined = candidate; at; at = IOS_PAGES[at].parent) if (at === id) return true;
    return false;
  });
}

const TITLE_PREFIX = 100;
const TITLE_WORD_PREFIX = 80;
const TITLE_CONTAINS = 60;
const KEYWORD_PREFIX = 55;
const KEYWORD_CONTAINS = 40;
const SUMMARY_WORD_PREFIX = 30;
const SUMMARY_CONTAINS = 25;
const TITLE_FUZZY = 22;
const KEYWORD_FUZZY = 18;
const PAGE_CONTAINS = 15;
const WORD_SPLIT = /[\s\p{P}]+/u;

/** Optimal String Alignment (Damerau-Levenshtein) distance, early-exiting past `maxDist`. */
function editDistanceWithin(a: string, b: string, maxDist: number): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return false;
  const cols = lb + 1;
  const dp = new Uint16Array((la + 1) * cols);
  for (let i = 0; i <= la; i++) dp[i * cols] = i;
  for (let j = 0; j <= lb; j++) dp[j] = j;
  for (let i = 1; i <= la; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let cell = Math.min(
        dp[(i - 1) * cols + j]! + 1,
        dp[i * cols + j - 1]! + 1,
        dp[(i - 1) * cols + j - 1]! + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        cell = Math.min(cell, dp[(i - 2) * cols + j - 2]! + 1);
      }
      dp[i * cols + j] = cell;
      if (cell < rowMin) rowMin = cell;
    }
    if (rowMin > maxDist) return false;
  }
  return dp[la * cols + lb]! <= maxDist;
}

function fuzzyMatchesToken(word: string, token: string): boolean {
  if (word.length < 4 || token.length < 3) return false;
  const maxDist = word.length >= 6 ? 2 : 1;
  if (editDistanceWithin(word, token, maxDist)) return true;
  if (token.length > word.length && editDistanceWithin(word, token.slice(0, word.length), 1)) return true;
  return false;
}

interface SearchableEntry {
  title: string;
  titleWords: string[];
  summary: string;
  summaryWords: string[];
  keywords: string[];
  keywordWords: string[];
  context: string;
}

function scoreWord(word: string, s: SearchableEntry): number | null {
  if (s.title.startsWith(word)) return TITLE_PREFIX;
  if (s.titleWords.some((part) => part.startsWith(word))) return TITLE_WORD_PREFIX;
  if (s.title.includes(word)) return TITLE_CONTAINS;
  if (s.keywords.some((kw) => kw.startsWith(word)) || s.keywordWords.some((part) => part.startsWith(word))) {
    return KEYWORD_PREFIX;
  }
  if (s.keywords.some((kw) => kw.includes(word))) return KEYWORD_CONTAINS;
  if (s.summaryWords.some((part) => part.startsWith(word))) return SUMMARY_WORD_PREFIX;
  if (s.summary.includes(word)) return SUMMARY_CONTAINS;
  if (s.context.includes(word)) return PAGE_CONTAINS;
  if (s.titleWords.some((part) => fuzzyMatchesToken(word, part))) return TITLE_FUZZY;
  if (s.keywordWords.some((part) => fuzzyMatchesToken(word, part))) return KEYWORD_FUZZY;
  return null;
}

/**
 * Ranks iOS Settings rows and navigation pages against `query`. Matches title, summary, keywords,
 * iOS page hierarchy, and section headings, with single-edit typo tolerance on words of 4+ chars.
 */
export function searchIosSettings(query: string, entries: SettingEntry[]): SettingEntry[] {
  const words = foldForSearch(query).split(WORD_SPLIT).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { entry: SettingEntry; score: number; index: number }[] = [];
  entries.forEach((entry, index) => {
    const title = foldForSearch(getString(entry.title));
    const summary = entry.summary ? foldForSearch(getString(entry.summary)) : "";
    const keywords = [...(entry.keywords ?? []), ...(LINK_KEYWORDS[entry.title] ?? [])].map(foldForSearch);
    const pathText = searchPathOfRow(entry.title).map((step) => getString(step)).join(" ");
    const sectionKey = SECTION_OF.get(entry.title);
    const sectionText = sectionKey ? getString(sectionKey) : "";
    const categoryText = getString(SETTINGS_CATEGORY_LABELS[entry.category]);
    const searchable: SearchableEntry = {
      title,
      titleWords: title.split(WORD_SPLIT).filter(Boolean),
      summary,
      summaryWords: summary.split(WORD_SPLIT).filter(Boolean),
      keywords,
      keywordWords: keywords.flatMap((kw) => kw.split(WORD_SPLIT)).filter(Boolean),
      context: foldForSearch(`${pathText} ${sectionText} ${categoryText}`),
    };
    let score = 0;
    for (const word of words) {
      const points = scoreWord(word, searchable);
      if (points === null) return;
      score += points;
    }
    scored.push({ entry, score, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map(({ entry }) => entry);
}

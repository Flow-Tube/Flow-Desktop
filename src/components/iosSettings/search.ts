import type { StringKey } from "../../lib/i18n/index";
import { MUSIC_HOME_SHELVES } from "../../lib/musicHomeShelves";
import { availableSettings, revealChain, type SettingEntry } from "../../lib/settings/settingsIndex";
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
  { title: "ios_thumbnail_size", summary: "ios_thumbnail_size_summary", keywords: ["compact", "list", "rows"], category: "appearance" },
  { title: "ios_tab_labels", summary: "ios_tab_labels_summary", keywords: ["names", "icons"], category: "appearance" },
  { title: "ios_hide_nav_on_scroll", keywords: ["bottom bar", "tab bar"], category: "appearance" },
  { title: "ios_grouped_quality", summary: "ios_grouped_quality_summary", keywords: ["codec", "chips"], category: "player" },
  { title: "ios_tilt_fullscreen", summary: "ios_tilt_fullscreen_summary", keywords: ["rotate", "landscape", "sideways"], category: "player" },
  { title: "ios_brightness_gesture", summary: "ios_brightness_gesture_summary", keywords: ["swipe"], category: "player" },
  { title: "ios_volume_gesture", summary: "ios_volume_gesture_summary", keywords: ["swipe"], category: "player" },
  { title: "ios_pinch_zoom", summary: "ios_pinch_zoom_summary", keywords: ["zoom", "fill", "crop", "two fingers"], category: "player" },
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
];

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
  about: /^(settings_version|about_changelog|about_notices|ios_device_info)$/,
};

export const isLink = (row: StringKey | LinkRow): row is LinkRow => typeof row !== "string";

const PAGE_IDS = Object.keys(IOS_PAGES) as IosPageId[];

const PAGE_OF = new Map<string, IosPageId>();
for (const id of PAGE_IDS) {
  for (const row of (IOS_PAGES[id].cards ?? []).flatMap((card) => card.rows ?? [])) {
    if (!isLink(row)) PAGE_OF.set(row, id);
    else if (!("page" in row.link)) PAGE_OF.set(row.title, id);
    else if (!PAGE_OF.has(row.title)) PAGE_OF.set(row.title, id);
  }
}
for (const shelf of MUSIC_HOME_SHELVES) PAGE_OF.set(shelf.title, "musichome");
PAGE_OF.set("ios_section_video_codec", "quality");
PAGE_OF.set("settings_app_icon", "appicon");

/** The page that shows the row titled `title`, or null when iOS has none. */
export function pageOfRow(title: StringKey): IosPageId | null {
  return PAGE_OF.get(title) ?? PAGE_IDS.find((id) => IN_SECTIONS[id]?.test(title)) ?? null;
}

/** Every row the iOS pages show, upstream's and ours. */
export const iosEntries = (): SettingEntry[] => [
  ...availableSettings({ portable: false }).filter((entry) => !NOT_ON_IOS.has(entry.title) && pageOfRow(entry.title)),
  ...IOS_SETTINGS,
];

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

import type { StringKey } from "../i18n/index";
import { CAN_CHOOSE_GLOW } from "../lyrics/useLyricsLook";
import { MUSIC_HOME_SHELVES } from "../musicHomeShelves";
import { IS_LINUX_RUNTIME } from "../platform";
import { canKeepScreenOn } from "../useKeepScreenOn";

export type SettingsCategory =
  | "appearance"
  | "profiles"
  | "player"
  | "keyboard"
  | "music"
  | "lyrics"
  | "content"
  | "subscriptions"
  | "privacy"
  | "wellbeing"
  | "taste"
  | "quality"
  | "network"
  | "language"
  | "downloads"
  | "data"
  | "about"
  /** The Extensions page, outside Settings: opening one of its rows goes there. */
  | "extensions";

/** The categories that are tabs of the Settings page. */
export type SettingsTab = Exclude<SettingsCategory, "extensions">;

export const SETTINGS_CATEGORY_LABELS: Record<SettingsCategory, StringKey> = {
  appearance: "settings_appearance",
  profiles: "settings_profiles",
  player: "settings_player",
  keyboard: "settings_keyboard_shortcuts",
  music: "settings_music",
  lyrics: "music_lyrics",
  content: "settings_content_ui",
  subscriptions: "settings_subscriptions_notifications",
  privacy: "settings_history_privacy",
  wellbeing: "settings_digital_wellbeing",
  taste: "settings_taste",
  quality: "settings_quality_codecs",
  network: "settings_network_buffer",
  language: "settings_language_region",
  downloads: "settings_downloads",
  data: "settings_data_backup",
  about: "settings_about",
  extensions: "extensions",
};

export interface SettingEntry {
  /** The row's title. A row's title is unique enough to find it again on its tab. */
  title: StringKey;
  summary?: StringKey;
  /** Other words someone might search for. */
  keywords?: readonly string[];
  category: SettingsCategory;
  /**
   * The row that reveals this one, such as the switch it appears under. Search names it, and
   * opens it when this row isn't on the page.
   */
  under?: StringKey;
  /** Whether this computer can show the row at all; search leaves it out when not. */
  available?: (context: SettingsSearchContext) => boolean;
}

/** What decides whether a row can exist here, beyond the build's platform. */
export interface SettingsSearchContext {
  /** Flow runs as the portable Windows copy. */
  portable: boolean;
}

const onLinux = () => IS_LINUX_RUNTIME;
const notOnLinux = () => !IS_LINUX_RUNTIME;
const portable = ({ portable }: SettingsSearchContext) => portable;

const rows = (category: SettingsCategory, entries: Omit<SettingEntry, "category">[]): SettingEntry[] =>
  entries.map((entry) => ({ ...entry, category }));

/**
 * Every option in Settings, in the order the tabs show them, then the Extensions page's.
 * `settingsIndex.test.ts` checks it covers them all.
 */
export const SETTINGS_INDEX: SettingEntry[] = [
  ...rows("appearance", [
    { title: "settings_theme_follow_system", summary: "settings_theme_follow_system_desc", keywords: ["dark", "light", "auto"] },
    { title: "settings_theme_light_mode", under: "settings_theme_follow_system" },
    { title: "settings_theme_dark_mode", under: "settings_theme_follow_system" },
    { title: "settings_theme_dark_style", keywords: ["amoled", "black"], under: "settings_theme_follow_system" },
    { title: "settings_interface_zoom", summary: "settings_interface_zoom_desc", keywords: ["zoom", "scale", "size", "bigger", "smaller"] },
    { title: "settings_window_buttons", summary: "settings_window_buttons_desc", keywords: ["title bar", "titlebar", "close", "minimize", "maximize", "tiling"] },
    { title: "settings_app_font", summary: "settings_app_font_desc", keywords: ["typeface", "condensed", "serif", "inter"] },
    { title: "font_choose_file", keywords: ["custom font", "ttf", "otf", "typeface"] },
    { title: "settings_highlight_new", summary: "settings_highlight_new_desc" },
    { title: "settings_highlight_new_days", under: "settings_highlight_new" },
    { title: "settings_expressive_sliders", summary: "settings_expressive_sliders_desc" },
    { title: "settings_show_scrollbars", summary: "settings_show_scrollbars_desc", keywords: ["scroll bar", "scroll position"] },
    { title: "settings_scrollbar_size", summary: "settings_scrollbar_size_desc", keywords: ["scroll bar", "wide", "thick", "drag"], under: "settings_show_scrollbars" },
    { title: "settings_app_icon", keywords: ["logo", "dock", "taskbar", "launcher", "nightly"] },
    { title: "settings_graphics_compat", summary: "settings_graphics_compat_desc", available: onLinux },
    { title: "settings_page_painting", summary: "settings_page_painting_desc", keywords: ["black", "thumbnails", "flicker", "nvidia", "cpu"], available: onLinux },
    { title: "graphics_try_faster", summary: "settings_graphics_try_faster_desc", keywords: ["lag", "slow", "gpu", "performance"], under: "settings_page_painting", available: onLinux },
    { title: "theme_presets", keywords: ["color", "palette", "dark", "light"] },
    { title: "theme_variant" },
    { title: "theme_custom" },
    { title: "theme_file", summary: "theme_file_description" },
  ]),
  ...rows("profiles", [
    { title: "profiles_ask_whos_watching", summary: "profiles_ask_whos_watching_summary", keywords: ["launch", "startup", "picker"] },
  ]),
  ...rows("player", [
    { title: "settings_autoplay", summary: "settings_autoplay_desc" },
    { title: "settings_queue_autoplay", summary: "settings_queue_autoplay_desc", keywords: ["playlist", "watch later", "up next"] },
    { title: "settings_autoplay_delay", summary: "settings_autoplay_delay_desc", keywords: ["countdown", "up next"] },
    { title: "settings_start_paused", summary: "settings_start_paused_desc", keywords: ["autoplay", "open", "pause"] },
    { title: "settings_loop_every_video", summary: "settings_loop_every_video_desc" },
    { title: "settings_stable_volume", summary: "settings_stable_volume_desc" },
    { title: "settings_video_loudness", summary: "settings_video_loudness_desc" },
    { title: "settings_volume_boost", summary: "settings_volume_boost_desc" },
    { title: "settings_play_several_windows", summary: "settings_play_several_windows_desc", keywords: ["at once", "together", "simultaneous", "concurrent", "pause"] },
    { title: "settings_stream_client", summary: "settings_stream_client_desc", keywords: ["player client", "visionos", "web", "tv", "android vr", "buffering"] },
    { title: "settings_remember_speed", summary: "settings_remember_speed_desc" },
    { title: "settings_speed_per_channel", summary: "settings_speed_per_channel_desc" },
    { title: "settings_music_normal_speed", summary: "settings_music_normal_speed_desc" },
    { title: "settings_default_speed" },
    { title: "settings_shorts_speed", summary: "settings_shorts_speed_desc", keywords: ["shorts", "playback speed", "remember"] },
    { title: "settings_custom_speed_presets", summary: "settings_custom_speed_presets_desc" },
    { title: "settings_speed_values", summary: "settings_speed_values_desc", under: "settings_custom_speed_presets" },
    { title: "settings_long_press_speed", summary: "settings_long_press_speed_desc" },
    { title: "settings_speed_slider", summary: "settings_speed_slider_desc" },
    { title: "settings_seek_interval", summary: "settings_seek_interval_desc" },
    { title: "settings_double_click_seek", summary: "settings_double_click_seek_desc" },
    { title: "settings_player_wheel", summary: "settings_player_wheel_desc" },
    { title: "settings_seek_frame_hold", summary: "settings_seek_frame_hold_desc", keywords: ["flicker", "black", "linux", "nvidia"], available: onLinux },
    { title: "settings_closed_captions", summary: "settings_closed_captions_desc" },
    { title: "settings_subtitles_videos", summary: "settings_subtitles_videos_desc" },
    { title: "settings_subtitles_shorts", summary: "settings_subtitles_shorts_desc" },
    { title: "settings_preferred_language" },
    { title: "settings_font_size" },
    { title: "settings_bold_subtitles" },
    { title: "settings_skip_controls", summary: "settings_skip_controls_desc" },
    { title: "settings_next_previous", summary: "settings_next_previous_desc" },
    { title: "settings_mini_continue_watching", summary: "settings_mini_continue_watching_desc" },
    { title: "settings_mini_player_size" },
    { title: "settings_auto_pip", summary: "settings_auto_pip_desc" },
    { title: "settings_pip_toggle", summary: "settings_pip_toggle_desc" },
    { title: "settings_pip_separate_window", summary: "settings_pip_separate_window_desc" },
    { title: "settings_pip_always_on_top", summary: "settings_pip_always_on_top_desc", under: "settings_pip_separate_window" },
    { title: "settings_pip_on_minimize", summary: "settings_pip_on_minimize_desc" },
    { title: "settings_fullscreen_title", summary: "settings_fullscreen_title_desc" },
    { title: "settings_controls_shade", summary: "settings_controls_shade_desc", keywords: ["dim", "dark", "scrim", "overlay"] },
    { title: "settings_feedback_animations", summary: "settings_feedback_animations_desc", keywords: ["animation", "ripple", "skip", "immersion", "immersive"] },
    { title: "settings_quality_names", summary: "settings_quality_names_desc", keywords: ["4K", "8K", "HD", "resolution", "label"] },
    { title: "settings_controls_hide_delay", summary: "settings_controls_hide_delay_desc", keywords: ["hide", "timeout", "delay", "immersion", "immersive"] },
    { title: "settings_ambient_mode", summary: "settings_ambient_mode_desc" },
    { title: "settings_ambient_glow", summary: "settings_ambient_glow_desc" },
    { title: "settings_adaptive_player", summary: "settings_adaptive_player_desc" },
    { title: "settings_paid_promotion", summary: "settings_paid_promotion_desc" },
    { title: "settings_end_screens", summary: "settings_end_screens_desc", keywords: ["end screen", "endscreen", "cards", "outro"] },
    { title: "settings_end_screens_hidden", summary: "settings_end_screens_desc", keywords: ["end screen", "channel", "hidden"], under: "settings_end_screens" },
    { title: "settings_description_tint", summary: "settings_description_tint_desc", keywords: ["color", "colour", "thumbnail"] },
    { title: "settings_ai_summaries", summary: "settings_ai_summaries_desc", keywords: ["ai", "gemini", "summary", "description"] },
    { title: "settings_idle_progress", summary: "settings_idle_progress_desc" },
    { title: "settings_frame_step", summary: "settings_frame_step_desc" },
    { title: "settings_button_next_previous", summary: "settings_button_next_previous_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_volume", summary: "settings_button_volume_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_chapters", summary: "settings_button_chapters_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_autoplay", summary: "settings_button_autoplay_desc" },
    { title: "settings_button_queue", summary: "settings_button_queue_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_live_chat", summary: "settings_button_live_chat_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_comments", summary: "settings_button_comments_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_sponsorblock", summary: "settings_button_sponsorblock_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_quality", summary: "settings_button_quality_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_speed", summary: "settings_button_speed_desc", keywords: ["player bar", "playback speed"] },
    { title: "settings_button_captions", summary: "settings_button_captions_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_screenshot", summary: "settings_button_screenshot_desc", keywords: ["player bar", "save frame", "capture", "snapshot", "picture"] },
    { title: "settings_button_play_on", summary: "settings_button_play_on_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_theater", summary: "settings_button_theater_desc", keywords: ["player bar", "hide"] },
    { title: "settings_button_fill_window", summary: "settings_button_fill_window_desc", keywords: ["player bar", "windowed fullscreen", "borderless"] },
    { title: "settings_button_fullscreen", summary: "settings_button_fullscreen_desc", keywords: ["player bar", "hide"] },
  ]),
  ...rows("keyboard", [
    { title: "settings_global_media_keys", summary: "settings_global_media_keys_desc", keywords: ["hotkey", "shortcut", "keyboard", "media"] },
    { title: "settings_trackpad_gestures", summary: "settings_trackpad_gestures_desc", keywords: ["swipe", "pinch", "gesture", "touchpad", "back"] },
    { title: "settings_single_key_shortcuts", summary: "settings_single_key_shortcuts_desc", keywords: ["shortcut", "speech", "accessibility"] },
    { title: "settings_shortcuts_search", summary: "settings_shortcuts_edit_hint", keywords: ["shortcut", "hotkey", "keyboard", "rebind", "customize", "keys"] },
  ]),
  ...rows("music", [
    { title: "music_equalizer", summary: "settings_music_equalizer_desc" },
    { title: "music_loudness_normalization", summary: "music_loudness_normalization_desc" },
    { title: "music_playback_speed", summary: "settings_music_speed_desc" },
    { title: "music_crossfade", summary: "music_crossfade_desc", keywords: ["fade", "transition", "blend", "gapless", "mix"] },
    { title: "settings_music_crossfade_length", keywords: ["duration", "seconds", "milliseconds", "crossfade"], under: "music_crossfade" },
    { title: "settings_crossfade_auto", summary: "settings_crossfade_auto_desc", keywords: ["crossfade"], under: "music_crossfade" },
    { title: "settings_crossfade_skip", summary: "settings_crossfade_skip_desc", keywords: ["crossfade"], under: "music_crossfade" },
    { title: "settings_crossfade_albums", summary: "settings_crossfade_albums_desc", keywords: ["gapless"], under: "music_crossfade" },
    { title: "settings_crossfade_curve", keywords: ["fade", "crossfade"], under: "music_crossfade" },
    { title: "settings_music_player_background", summary: "settings_music_player_background_desc" },
    { title: "music_side_pane_cover_colors", summary: "music_side_pane_cover_colors_summary", keywords: ["up next", "queue", "lyrics", "panel"] },
    { title: "settings_animated_artwork", summary: "settings_animated_artwork_desc", keywords: ["motion", "video", "cover"] },
    { title: "settings_hide_music_artwork", summary: "settings_hide_music_artwork_desc", keywords: ["cover"] },
    { title: "settings_music_seek_bar", keywords: ["slider", "seek", "progress", "wavy"], under: "settings_expressive_sliders" },
    { title: "mini_player_style", summary: "mini_player_style_summary", keywords: ["dock", "pill", "classic", "bar"] },
    { title: "mini_bar_background", summary: "mini_bar_background_summary", keywords: ["dock", "colors", "black", "outlined"] },
    { title: "mini_bar_buttons", summary: "mini_bar_buttons_summary", keywords: ["dock", "order", "controls"], under: "mini_player_style" },
    { title: "mini_bar_width", summary: "mini_bar_width_summary", keywords: ["dock", "pill", "size"], under: "mini_player_style" },
    { title: "mini_cover_ring", summary: "mini_cover_ring_summary", keywords: ["dock", "progress"], under: "mini_player_style" },
    { title: "mini_bar_progress", summary: "mini_bar_progress_summary", keywords: ["dock", "seek", "wavy", "line"], under: "mini_player_style" },
    { title: "mini_bar_time", summary: "mini_bar_time_summary", keywords: ["dock", "elapsed", "remaining"], under: "mini_player_style" },
    { title: "lyrics_in_mini_player", summary: "lyrics_in_mini_player_summary", keywords: ["dock", "sung", "karaoke"], under: "mini_player_style" },
    { title: "mini_cover_tap", summary: "mini_cover_tap_summary", keywords: ["dock", "click", "play", "pause"], under: "mini_player_style" },
    { title: "mini_bar_swipe_left", summary: "mini_bar_swipe_summary", keywords: ["dock", "gesture", "next", "close"] },
    { title: "mini_bar_swipe_right", summary: "mini_bar_swipe_summary", keywords: ["dock", "gesture", "previous", "close"] },
    { title: "settings_music_artwork_size", summary: "settings_music_artwork_size_desc", keywords: ["cards", "cover"] },
    { title: "settings_music_artwork_control_colors", summary: "settings_music_artwork_control_colors_desc" },
    { title: "settings_music_split_transport", summary: "settings_music_split_transport_desc", keywords: ["previous", "next", "skip", "play", "pause", "buttons"] },
    { title: "settings_music_plain_control_colors", summary: "settings_music_plain_control_colors_desc", under: "settings_music_artwork_control_colors" },
    { title: "settings_music_player_follow_light_theme", summary: "settings_music_player_follow_light_theme_desc" },
    { title: "settings_music_audio_quality", summary: "settings_music_audio_quality_desc" },
    { title: "settings_music_restore_queue", summary: "settings_music_restore_queue_desc" },
    { title: "settings_music_resume_long_tracks", summary: "settings_music_resume_long_tracks_desc" },
    { title: "settings_music_queue_swipe_left", summary: "settings_music_queue_swipe_desc" },
    { title: "settings_music_queue_swipe_right", summary: "settings_music_queue_swipe_desc" },
    { title: "settings_music_sleep_timer_button", summary: "settings_music_sleep_timer_button_desc" },
    { title: "music_autoplay", summary: "music_autoplay_desc", keywords: ["endless radio", "queue"] },
    { title: "settings_open_music_player_on_play", summary: "settings_open_music_player_on_play_desc" },
    { title: "settings_pause_when_muted", summary: "settings_pause_when_muted_desc" },
    { title: "settings_music_tray" },
    { title: "settings_music_artist_facts", summary: "settings_music_artist_facts_desc", keywords: ["last.fm", "musicbrainz", "genres", "about", "privacy"] },
    ...MUSIC_HOME_SHELVES.map((shelf) => ({ title: shelf.title, keywords: ["music home", "shelf", "section"] })),
    { title: "scrobbling_import", summary: "scrobbling_import_summary", keywords: ["last.fm", "libre.fm", "listenbrainz"] },
  ]),
  ...rows("lyrics", [
    { title: "lyrics_alignment" },
    { title: "lyrics_background", summary: "lyrics_background_summary", keywords: ["colorful", "moving", "cover", "wallpaper"] },
    { title: "lyrics_animation", summary: "lyrics_animation_summary", keywords: ["cadence", "classic", "calm", "karaoke", "motion"] },
    { title: "lyrics_glow", summary: "lyrics_glow_summary", keywords: ["karaoke", "held note", "bright"], available: () => CAN_CHOOSE_GLOW },
    { title: "lyrics_show_translation", summary: "lyrics_show_translation_summary" },
    { title: "lyrics_show_romanization", summary: "lyrics_show_romanization_summary" },
    { title: "lyrics_auto_romanize", summary: "lyrics_auto_romanize_summary", keywords: ["transliterate", "latin"], under: "lyrics_show_romanization" },
    { title: "lyrics_romanization_only", summary: "lyrics_romanization_only_summary", keywords: ["transliterate", "latin"], under: "lyrics_show_romanization" },
    { title: "lyrics_keep_screen_on", summary: "lyrics_keep_screen_on_summary", keywords: ["awake", "sleep", "display"], available: canKeepScreenOn },
    { title: "lyrics_in_media_controls", summary: "lyrics_in_media_controls_summary", keywords: ["lock screen", "now playing", "control center", "notification"] },
    { title: "lyrics_in_media_controls_timing", summary: "lyrics_in_media_controls_timing_summary", under: "lyrics_in_media_controls" },
    { title: "lyrics_sponsorblock_timing", summary: "lyrics_sponsorblock_timing_summary", keywords: ["sponsorblock", "music video", "offset"] },
    { title: "lyrics_blur_other_lines", summary: "lyrics_blur_other_lines_summary", available: notOnLinux },
    { title: "settings_lyrics_providers" },
    { title: "settings_lyrics_cache" },
  ]),
  ...rows("content", [
    { title: "settings_grid_columns" },
    { title: "settings_video_title_lines", summary: "settings_video_title_lines_desc" },
    { title: "settings_hover_previews", summary: "settings_hover_previews_desc", keywords: ["hover", "preview", "thumbnail", "storyboard", "frames", "video", "inline", "autoplay"] },
    { title: "settings_video_thumbnails", summary: "settings_video_thumbnails_desc", keywords: ["thumbnail", "frame", "clickbait", "dearrow", "cover", "picture"] },
    { title: "settings_home_feed", summary: "settings_home_feed_desc" },
    { title: "settings_app_logo", summary: "settings_app_logo_desc" },
    { title: "settings_topbar_profile", summary: "settings_topbar_profile_desc", keywords: ["profile", "avatar", "account", "top bar", "header", "hide"] },
    { title: "settings_topbar_deep_flow", summary: "settings_topbar_deep_flow_desc", keywords: ["deep flow", "incognito", "top bar", "header", "hide"] },
    { title: "settings_shorts_shelf", summary: "settings_shorts_shelf_desc" },
    { title: "settings_home_shorts_shelf", summary: "settings_home_shorts_shelf_desc" },
    { title: "settings_continue_watching", summary: "settings_continue_watching_desc" },
    { title: "settings_home_subscriptions", summary: "settings_home_subscriptions_desc" },
    { title: "settings_home_refresh_on_reselect", summary: "settings_home_refresh_on_reselect_desc" },
    { title: "settings_home_max_age", summary: "settings_home_max_age_desc" },
    { title: "settings_watch_layout", summary: "settings_watch_layout_desc", keywords: ["tabs", "watch page", "sidebar", "columns"] },
    { title: "settings_video_category", summary: "settings_video_category_desc", keywords: ["genre", "topic", "metadata"] },
    { title: "settings_comments", summary: "settings_comments_desc" },
    { title: "settings_comment_gifs", summary: "settings_comment_gifs_desc", keywords: ["gif", "animated", "image"] },
    { title: "settings_notes", summary: "settings_notes_desc" },
    { title: "settings_channel_notes", summary: "settings_channel_notes_desc" },
    { title: "settings_video_notes", summary: "settings_video_notes_desc" },
    { title: "settings_titles_enabled", summary: "settings_titles_enabled_desc", keywords: ["movies", "tv", "shows", "series", "tmdb", "watchlist", "beta"] },
    { title: "settings_titles_tmdb_token", summary: "settings_titles_tmdb_token_desc", keywords: ["tmdb", "api key", "token"] },
    { title: "settings_titles_anilist", summary: "settings_titles_anilist_desc", keywords: ["anime", "anilist", "seasonal", "trending", "movies", "tv"] },
    { title: "settings_titles_show_adult", summary: "settings_titles_show_adult_desc", keywords: ["adult", "18", "mature", "nsfw", "filter", "movies", "tv"] },
    { title: "settings_titles_max_rating", summary: "settings_titles_max_rating_desc", keywords: ["age", "rating", "certification", "parental", "kids", "pg", "filter"] },
    { title: "titles_services_title", summary: "titles_services_desc", keywords: ["streaming", "services", "netflix", "providers", "subscriptions", "movies", "tv"] },
    { title: "settings_titles_spoiler_blur", summary: "settings_titles_spoiler_blur_desc", keywords: ["spoiler", "blur", "episodes", "movies", "tv"] },
    { title: "settings_titles_hide_watched_rows", summary: "settings_titles_hide_watched_rows_desc", keywords: ["hide", "watched", "completed", "seen", "movies", "tv"] },
    { title: "settings_titles_hide_watched_episodes", summary: "settings_titles_hide_watched_episodes_desc", keywords: ["hide", "watched", "episodes", "seen", "season"] },
    { title: "titles_hide_filler", summary: "settings_titles_hide_filler_desc", keywords: ["filler", "anime", "recap", "episodes", "canon"] },
    { title: "settings_related_videos", summary: "settings_related_videos_desc" },
    { title: "settings_live_chat", summary: "settings_live_chat_desc" },
    { title: "settings_show_watch_progress", summary: "settings_show_watch_progress_desc", keywords: ["progress bar", "watched"] },
    { title: "settings_hide_watched_home", summary: "settings_hide_watched_home_desc" },
    { title: "settings_hide_watched_subscriptions", summary: "settings_hide_watched_subscriptions_desc" },
    { title: "settings_hide_watched_shorts", summary: "settings_hide_watched_shorts_desc" },
    { title: "settings_watched_threshold", summary: "settings_watched_threshold_desc", keywords: ["finished", "progress"] },
    { title: "settings_hide_seen", summary: "settings_hide_seen_desc" },
    { title: "settings_remove_watched_watch_later", summary: "settings_remove_watched_watch_later_desc", keywords: ["watch later"] },
    { title: "settings_blocked_mode", summary: "settings_blocked_mode_desc" },
    { title: "settings_show_shorts_content", summary: "settings_show_shorts_content_desc", keywords: ["hide shorts", "no shorts"] },
    { title: "settings_channel_shorts_tab", summary: "settings_channel_shorts_tab_desc" },
    { title: "settings_disable_shorts_player", summary: "settings_disable_shorts_player_desc" },
    { title: "settings_shorts_playback_mode", summary: "settings_shorts_playback_mode_desc" },
    { title: "settings_shorts_auto_scroll_seconds", under: "settings_shorts_playback_mode" },
    { title: "settings_show_music_content", summary: "settings_show_music_content_desc", keywords: ["hide music", "no music", "youtube music"] },
    { title: "settings_open_links", summary: "settings_open_links_desc", keywords: ["links", "browser", "extension", "default", "url"] },
    { title: "settings_open_in_flow_bookmark", summary: "settings_open_in_flow_bookmark_desc", keywords: ["bookmarklet", "safari", "links", "browser"] },
    { title: "settings_group_library_sections", keywords: ["library", "hide", "history", "playlists", "albums", "likes", "downloads"] },
    { title: "settings_start_page", summary: "settings_start_page_desc" },
    { title: "settings_tabs_enabled", summary: "settings_tabs_enabled_desc" },
    { title: "settings_tab_layout", summary: "settings_tab_layout_desc", keywords: ["horizontal", "vertical", "tab bar", "side rail"] },
    { title: "settings_shorts_tab" },
    { title: "settings_music_tab" },
    { title: "settings_categories_tab", summary: "settings_categories_tab_desc" },
  ]),
  ...rows("subscriptions", [
    { title: "settings_refresh_startup", summary: "settings_refresh_startup_desc" },
    { title: "settings_show_videos" },
    { title: "settings_show_shorts" },
    { title: "settings_show_live" },
    { title: "settings_hide_unplayable", summary: "settings_hide_unplayable_desc" },
    { title: "settings_subs_checked_count", summary: "settings_subs_checked_count_desc" },
    { title: "settings_subs_posts_chip", summary: "settings_subs_posts_chip_desc", keywords: ["community", "posts"] },
    { title: "settings_subs_organize", summary: "settings_subs_organize_desc", keywords: ["tags", "groups", "labels", "filter"] },
    { title: "settings_subs_ungrouped", summary: "settings_subs_ungrouped_desc", keywords: ["groups", "chip"] },
    { title: "settings_subs_sidebar_groups", summary: "settings_subs_sidebar_groups_desc", keywords: ["sidebar", "folders", "tree"] },
    { title: "settings_subs_collaborations", summary: "settings_subs_collaborations_desc" },
    { title: "settings_notifications_enabled", summary: "settings_notifications_enabled_desc" },
    { title: "settings_notif_shorts", summary: "settings_notif_shorts_desc" },
    { title: "settings_notification_interval", summary: "settings_notification_interval_desc" },
  ]),
  ...rows("privacy", [
    { title: "deep_flow_mode_title" },
    { title: "deep_flow_expire_duration_title" },
    { title: "deep_flow_save_history_title", summary: "deep_flow_save_history_subtitle" },
    { title: "settings_pause_watch_history", summary: "settings_pause_watch_history_desc", keywords: ["privacy", "incognito"] },
    { title: "settings_pause_search_history", summary: "settings_pause_search_history_desc", keywords: ["privacy", "save"] },
    { title: "settings_pause_search_suggestions", summary: "settings_pause_search_suggestions_desc", keywords: ["suggestions"] },
    { title: "settings_search_history_size" },
    { title: "settings_auto_delete_search_history", keywords: ["privacy", "retention"] },
    { title: "settings_search_history_retention" },
    { title: "settings_clear_search_history", summary: "settings_clear_search_history_desc" },
  ]),
  ...rows("wellbeing", [
    { title: "bedtime_reminder_title", summary: "bedtime_reminder_subtitle", keywords: ["sleep", "wellbeing", "screen time"] },
    { title: "bedtime_start_title", summary: "bedtime_notification_note", under: "bedtime_reminder_title" },
    { title: "bedtime_end_title", under: "bedtime_reminder_title" },
    { title: "break_reminder_title", summary: "break_reminder_subtitle", keywords: ["wellbeing", "screen time", "usage"] },
    { title: "frequency_dialog_title", summary: "frequency_description", under: "break_reminder_title" },
  ]),
  ...rows("taste", [
    { title: "recap_title", summary: "recap_summary", keywords: ["wrapped", "stats", "statistics", "year in review", "watch time", "listening time", "most watched", "top artists"] },
    { title: "taste_add_interest" },
    { title: "taste_current_interests" },
    { title: "taste_browse_interests" },
    { title: "taste_block_topic" },
    { title: "taste_current_blocked" },
    { title: "taste_quick_block" },
    { title: "taste_groups_title", summary: "taste_groups_desc" },
    { title: "taste_remembered_title" },
    { title: "taste_hidden_channels" },
    { title: "taste_export_music", summary: "taste_export_music_desc", keywords: ["backup", "music brain"] },
    { title: "taste_import_music", summary: "taste_import_music_desc", keywords: ["restore", "music brain"] },
    { title: "taste_reset_music", summary: "taste_reset_music_desc", keywords: ["clear", "music brain"] },
  ]),
  ...rows("quality", [
    { title: "settings_default_resolution", summary: "settings_default_resolution_desc" },
    { title: "settings_preferred_codec" },
    { title: "settings_fast_quality_switch", summary: "settings_fast_quality_switch_desc" },
    { title: "settings_shorts_resolution", summary: "settings_shorts_resolution_desc" },
    { title: "settings_audio_track_language", summary: "settings_audio_track_language_desc", keywords: ["dub", "dubbed", "language"] },
    { title: "settings_titles_autoplay", summary: "settings_titles_autoplay_desc", keywords: ["movies", "tv", "source", "stream"], under: "settings_titles_enabled" },
    { title: "settings_titles_max_height", summary: "settings_titles_max_height_desc", keywords: ["movies", "tv", "quality", "resolution", "1080p", "4k"], under: "settings_titles_enabled" },
    { title: "settings_titles_max_size", summary: "settings_titles_max_size_desc", keywords: ["size", "gigabytes", "torrent", "file", "stremio"], under: "settings_titles_enabled" },
    { title: "settings_titles_my_languages", summary: "settings_titles_my_languages_desc", keywords: ["movies", "tv", "sources", "extensions", "language", "faster", "speed"], under: "settings_titles_enabled" },
    { title: "settings_titles_audio", summary: "settings_titles_audio_desc", keywords: ["movies", "tv", "dub", "dubbed", "original", "language", "audio", "subtitles"], under: "settings_titles_enabled" },
  ]),
  ...rows("network", [
    { title: "settings_buffering_strategy", summary: "settings_buffering_strategy_desc" },
    { title: "settings_min_buffer", summary: "settings_min_buffer_desc", under: "settings_buffering_strategy" },
    { title: "settings_max_buffer", summary: "settings_max_buffer_desc", under: "settings_buffering_strategy" },
    { title: "settings_startup_prebuffer", summary: "settings_startup_prebuffer_desc", under: "settings_buffering_strategy" },
    { title: "settings_rebuffer_recovery", summary: "settings_rebuffer_recovery_desc", under: "settings_buffering_strategy" },
    { title: "settings_cache_artwork", summary: "settings_cache_artwork_desc", keywords: ["images", "thumbnails", "storage", "clear"] },
    { title: "settings_cache_lyrics", summary: "settings_cache_lyrics_desc", keywords: ["storage", "clear"] },
    { title: "settings_cache_network", summary: "settings_cache_network_desc", keywords: ["storage", "clear", "responses"] },
    { title: "settings_remote_signature_fallback", summary: "settings_remote_signature_fallback_desc" },
    { title: "settings_prefer_ipv4", summary: "settings_prefer_ipv4_desc", keywords: ["ipv6", "bot", "sign in", "network"] },
    { title: "settings_media_encrypted_dns", summary: "settings_media_encrypted_dns_desc", keywords: ["dns", "doh", "blocked", "movies", "sources", "network"], under: "settings_titles_enabled" },
    { title: "settings_enable_proxy", summary: "settings_enable_proxy_desc", keywords: ["vpn", "socks", "network"] },
    { title: "settings_proxy_protocol", under: "settings_enable_proxy" },
    { title: "settings_proxy_host", under: "settings_enable_proxy" },
    { title: "settings_proxy_port", under: "settings_enable_proxy" },
    { title: "settings_proxy_username", summary: "settings_proxy_username_desc", under: "settings_enable_proxy" },
    { title: "settings_proxy_password", under: "settings_enable_proxy" },
  ]),
  ...rows("language", [
    { title: "settings_region_picker", summary: "settings_region_picker_desc" },
    { title: "settings_trending_region", summary: "settings_content_country_desc", keywords: ["region", "location", "gl", "trending", "explore"] },
    { title: "settings_app_language", summary: "settings_app_language_desc", keywords: ["translation", "locale"] },
    { title: "settings_content_language", summary: "settings_content_language_desc" },
    { title: "settings_original_titles", summary: "settings_original_titles_desc" },
  ]),
  ...rows("downloads", [
    { title: "settings_download_quality", summary: "settings_download_quality_desc" },
    { title: "settings_download_codec", summary: "settings_download_codec_desc" },
    { title: "settings_download_music_quality", summary: "settings_download_music_quality_desc" },
    { title: "settings_download_concurrency", summary: "settings_download_concurrency_desc" },
    { title: "settings_download_notifications", summary: "settings_download_notifications_desc" },
    { title: "settings_parallel_fragments", summary: "settings_parallel_fragments_desc" },
    { title: "settings_concurrent_threads", summary: "settings_concurrent_threads_desc" },
    { title: "settings_download_poster_sidecar", summary: "settings_download_poster_sidecar_desc" },
    { title: "settings_download_lyrics_file", summary: "settings_download_lyrics_file_desc" },
    { title: "settings_auto_download_opened", summary: "settings_auto_download_opened_desc", keywords: ["automatic", "offline"] },
    { title: "settings_auto_download_likes", summary: "settings_auto_download_likes_desc", keywords: ["automatic", "offline", "music"] },
    { title: "settings_video_download_folder", keywords: ["location", "path"] },
    { title: "settings_music_download_folder", keywords: ["location", "path"] },
    { title: "settings_thumbnail_download_folder", keywords: ["location", "path", "poster", "image"] },
    { title: "settings_titles_download_folder", summary: "settings_titles_download_folder_desc", keywords: ["movies", "tv", "download", "offline", "folder", "location"], under: "settings_titles_enabled" },
    { title: "settings_titles_download_height", summary: "settings_titles_download_height_desc", keywords: ["movies", "tv", "download", "offline", "quality", "resolution"], under: "settings_titles_enabled" },
    { title: "settings_titles_download_subtitles", summary: "settings_titles_download_subtitles_desc", keywords: ["movies", "tv", "download", "offline", "subtitles", "srt"], under: "settings_titles_enabled" },
    { title: "settings_titles_download_delete_watched", summary: "settings_titles_download_delete_watched_desc", keywords: ["movies", "tv", "download", "offline", "delete", "watched", "space"], under: "settings_titles_enabled" },
    { title: "settings_find_earlier_downloads", summary: "settings_find_earlier_downloads_desc", keywords: ["recover", "restore"] },
    { title: "settings_retag_downloads", summary: "settings_retag_downloads_desc", keywords: ["metadata"] },
    { title: "settings_download_subtitles", summary: "settings_download_subtitles_desc" },
    { title: "settings_local_media_folders", summary: "settings_local_media_folders_desc", keywords: ["local", "files", "library"] },
    { title: "settings_local_media_excluded", summary: "settings_local_media_excluded_desc", keywords: ["local", "hidden", "folders"] },
    { title: "settings_local_media_hide_recordings", summary: "settings_local_media_hide_recordings_desc", keywords: ["local", "voice notes"] },
    { title: "settings_local_media_min_audio", keywords: ["local", "short", "length"] },
  ]),
  ...rows("data", [
    { title: "settings_backup_frequency", summary: "settings_backup_frequency_desc", keywords: ["automatic", "schedule"] },
    { title: "settings_backup_scope" },
    { title: "settings_backup_folder" },
    { title: "settings_backup_last_run", under: "settings_backup_frequency" },
    { title: "settings_backup_run_now", summary: "settings_backup_run_now_desc" },
    { title: "settings_history_records" },
    { title: "settings_subscriptions_count" },
    { title: "settings_import_restore", summary: "settings_import_restore_desc", keywords: ["backup"] },
    { title: "settings_diagnostics", summary: "settings_diagnostics_desc", keywords: ["logs"] },
    { title: "settings_export_data", summary: "settings_export_data_desc", keywords: ["backup", "save"] },
    { title: "settings_export_history", summary: "settings_export_history_desc", keywords: ["takeout", "libretube"] },
    { title: "settings_export_newpipe", summary: "settings_export_newpipe_desc", keywords: ["subscriptions"] },
    { title: "settings_clear_cache", summary: "settings_clear_cache_desc", keywords: ["reset", "delete"] },
    { title: "settings_reset_profile", summary: "settings_reset_profile_desc", keywords: ["factory reset", "start over", "erase", "wipe"] },
  ]),
  ...rows("about", [
    { title: "settings_auto_update", summary: "settings_auto_update_desc" },
    { title: "settings_check_for_updates" },
    { title: "settings_version" },
    { title: "about_changelog", summary: "about_changelog_summary", keywords: ["release notes", "what's new"] },
    { title: "about_notices", summary: "about_notices_summary", keywords: ["licence", "license", "open source", "third party"] },
    { title: "settings_portable_folder", keywords: ["portable", "usb", "folder"], available: portable },
    { title: "settings_portable_remove", summary: "settings_portable_remove_desc", keywords: ["portable", "credential manager", "clean up", "uninstall"], available: portable },
  ]),
  ...rows("extensions", [
    { title: "extensions_sponsor_block", summary: "extensions_sponsor_block_description", keywords: ["sponsor", "skip", "segments", "intro", "outro"] },
    { title: "extensions_de_arrow", summary: "extensions_de_arrow_description", keywords: ["clickbait", "titles", "thumbnails"] },
    { title: "extensions_de_arrow_random_frame", summary: "extensions_de_arrow_random_frame_description", keywords: ["dearrow", "thumbnail", "frame"], under: "extensions_de_arrow" },
    { title: "extensions_de_arrow_thumbnails_only", summary: "extensions_de_arrow_thumbnails_only_description", keywords: ["dearrow", "clickbait", "frame"], under: "extensions_de_arrow" },
    { title: "extensions_de_arrow_badge", summary: "extensions_de_arrow_badge_description", keywords: ["dearrow"], under: "extensions_de_arrow" },
    { title: "extensions_return_dislike", summary: "extensions_return_dislike_description", keywords: ["dislikes", "ryd", "thumbs down"] },
    { title: "discord_title", summary: "discord_description", keywords: ["rich presence", "status", "activity"] },
    { title: "extensions_submit_segments", summary: "extensions_submit_segments_description", keywords: ["sponsorblock", "submit", "segments"] },
    { title: "ai_list_block_title", summary: "ai_list_block_summary", keywords: ["ai", "slop", "generated"] },
    { title: "ai_list_warn_title", summary: "ai_list_warn_summary", keywords: ["ai", "slop", "generated"] },
    { title: "ai_music_block_title", summary: "ai_music_block_summary", keywords: ["ai", "generated", "songs"] },
    { title: "ai_list_status_title", keywords: ["ai", "aislist", "refresh"], under: "ai_list_block_title" },
    { title: "ai_list_source_title", keywords: ["ai", "server", "aislist"] },
    { title: "ai_list_attribution_title", keywords: ["ai", "aislist"] },
    { title: "ai_music_attribution_soul_title", keywords: ["ai", "music"], under: "ai_music_block_title" },
    { title: "ai_music_attribution_blocker_title", keywords: ["ai", "music", "spotify"], under: "ai_music_block_title" },
    { title: "ai_report_enabled_title", summary: "ai_report_enabled_summary", keywords: ["ai", "report"] },
    { title: "ai_report_name_title", keywords: ["ai", "report", "name"] },
  ]),
];

/** The rows this computer can show, for search and for the dots that mark new settings. */
export const availableSettings = (context: SettingsSearchContext): SettingEntry[] =>
  SETTINGS_INDEX.filter((entry) => entry.available?.(context) ?? true);

const BY_TITLE = new Map<string, SettingEntry>(SETTINGS_INDEX.map((entry) => [entry.title, entry]));

/** `entry`, then the row that reveals it, then the row that reveals that one, and so on. */
export function revealChain(entry: SettingEntry): SettingEntry[] {
  const chain = [entry];
  for (let next = entry.under && BY_TITLE.get(entry.under); next && !chain.includes(next); next = next.under && BY_TITLE.get(next.under)) {
    chain.push(next);
  }
  return chain;
}

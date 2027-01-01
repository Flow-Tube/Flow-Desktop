import type { ComponentType } from "react";
import {
  AppWindow,
  Archive,
  Bell,
  Bug,
  Car,
  CirclePlay,
  Compass,
  Download,
  Funnel,
  Gauge,
  Globe,
  HandHeart,
  History,
  Hourglass,
  Info,
  Languages,
  Lock,
  MonitorSmartphone,
  Palette,
  PanelBottom,
  Puzzle,
  RefreshCw,
  Rows2,
  SlidersHorizontal,
  SunMoon,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import type { StringKey } from "../../lib/i18n/index";
import type { SettingsCategory } from "../../lib/settings/settingsIndex";
import { ExtensionsPage } from "../../pages/ExtensionsPage";
import { AiListSettings } from "../extensions/AiListSettings";
import { MediaSourcesSettings } from "../titles/sources/MediaSourcesSettings";
import { ScrobblingSection } from "../scrobbling/ScrobblingSection";
import { BlockedKeywordsPanel } from "../settings/BlockedKeywordsPanel";
import { LibrarySectionsGroup } from "../settings/LibrarySectionsGroup";
import { LocalMediaSettings } from "../settings/LocalMediaSettings";
import { TitlesDownloadSettingsGroup } from "../settings/TitlesDownloadSettingsGroup";
import { TitlesPlaybackSettingsGroup } from "../settings/TitlesPlaybackSettingsGroup";
import { TitlesSettingsGroup } from "../settings/TitlesSettingsGroup";
import { WatchTimeCard } from "../settings/WatchTimeCard";
import { MusicHomeSettings } from "../settings/music/MusicHomeSettings";
import { ArtistFactsSetting } from "../settings/music/ArtistFactsSetting";
import { AboutTab } from "../settings/tabs/AboutTab";
import { AppearanceTab } from "../settings/tabs/AppearanceTab";
import { CacheGroup } from "../settings/tabs/CacheGroup";
import { ContentTab } from "../settings/tabs/ContentTab";
import { DataTab } from "../settings/tabs/DataTab";
import { DownloadsTab } from "../settings/tabs/DownloadsTab";
import { LanguageTab } from "../settings/tabs/LanguageTab";
import { LyricsTab } from "../settings/tabs/LyricsTab";
import { MusicTab } from "../settings/tabs/MusicTab";
import { NetworkTab } from "../settings/tabs/NetworkTab";
import { PlayerTab } from "../settings/tabs/PlayerTab";
import { PrivacyTab } from "../settings/tabs/PrivacyTab";
import { ProfilesTab } from "../settings/tabs/ProfilesTab";
import { QualityTab } from "../settings/tabs/QualityTab";
import { SubscriptionsTab } from "../settings/tabs/SubscriptionsTab";
import { WellbeingTab } from "../settings/tabs/WellbeingTab";
import { AppIconPicker } from "./AppIconPicker";
import { CodecChoice } from "./CodecChoice";
import { CarPlayGuide } from "./CarPlayGuide";
import {
  AppearanceRows,
  CarPlayRows,
  ContentRows,
  DownloadRows,
  IntegrationRows,
  LanguageRows,
  MusicRows,
  NotificationRows,
  PlaybackRows,
  QualityRows,
  ResumeRewindRows,
  SecurityRows,
  WellbeingRows,
} from "./DeviceRows";
import { DeviceInfoCard } from "./DeviceInfoCard";
import { LyricsProvidersBlock } from "./LyricsProvidersBlock";
import { SponsorBlockDetails } from "./SponsorBlockDetails";
import { ShortsAllowlistPanel } from "./ShortsAllowlistPanel";
import { TastePage, TopicsPage } from "./TastePages";
import { ThemePalettes } from "./ThemePalettes";
import { WatchButtonOrder } from "./WatchButtonOrder";

export type IosPageId =
  | "home"
  | "taste"
  | "topics"
  | "appearance"
  | "theme"
  | "appicon"
  | "navbar"
  | "playerlook"
  | "language"
  | "playback"
  | "lyricsproviders"
  | "buffer"
  | "watchbuttons"
  | "carplay"
  | "quality"
  | "content"
  | "musichome"
  | "libraryhome"
  | "titles"
  | "integrations"
  | "sponsorblock"
  | "aicontent"
  | "scrobbling"
  | "profiles"
  | "backup"
  | "history"
  | "downloads"
  | "localmedia"
  | "cache"
  | "notifications"
  | "network"
  | "wellbeing"
  | "security"
  | "about";

/** A row that opens a page here, another screen of the app, a web page, or an in-app action. */
export interface LinkRow {
  link: { page: IosPageId } | { path: string } | { url: string } | { action: "restartTutorial" };
  title: StringKey;
  summary?: StringKey;
  icon?: LucideIcon;
}

export interface Card {
  title?: StringKey;
  footer?: StringKey;
  /** Rows by their title, drawn by one of the page's sources, or links. */
  rows?: ReadonlyArray<StringKey | LinkRow>;
  /** Something other than rows inside the card, under them. */
  content?: ComponentType;
}

export interface IosPage {
  title: StringKey;
  /** The page above it; the home page when left out. */
  parent?: IosPageId;
  /** What draws the rows (see slots.tsx). */
  sources?: readonly ComponentType[];
  cards?: readonly Card[];
  /** A page or group with cards of its own, after `cards`. */
  sections?: readonly ComponentType[];
}

const page = (id: IosPageId, title: StringKey, summary?: StringKey, icon?: LucideIcon): LinkRow => ({
  link: { page: id },
  title,
  summary,
  icon,
});

export const RELEASES_URL = "https://github.com/redshark-dev/Flow-iOS/releases/latest";

/** Settings as Flow for Android groups them, with only what works on iOS. */
export const IOS_PAGES: Record<IosPageId, IosPage> = {
  home: {
    title: "settings_title",
    sources: [PrivacyTab, ScrobblingSection, AppearanceRows],
    cards: [
      {
        title: "ios_section_flow_engine",
        footer: "ios_deep_flow_footer",
        rows: [
          "deep_flow_mode_title",
          "deep_flow_expire_duration_title",
          "deep_flow_save_history_title",
          "scrobbling_deep_flow",
          "ios_deep_flow_on_search",
          page("topics", "ios_page_topics", "ios_page_topics_summary", Funnel),
        ],
      },
      {
        title: "ios_section_look",
        rows: [
          page("appearance", "settings_appearance", "ios_page_appearance_summary", Palette),
          page("language", "settings_language_region", "ios_page_language_summary", Languages),
        ],
      },
      {
        title: "ios_section_watching",
        rows: [
          page("playback", "ios_page_playback", "ios_page_playback_summary", CirclePlay),
          page("carplay", "ios_page_carplay", "ios_page_carplay_summary", Car),
          page("quality", "player_menu_quality", "ios_page_quality_summary", Gauge),
          page("content", "ios_page_content", "ios_page_content_summary", Rows2),
          page("integrations", "extensions_integrations", "ios_page_integrations_summary", Puzzle),
        ],
      },
      {
        title: "ios_section_data",
        rows: [
          page("profiles", "settings_profiles", "ios_page_profiles_summary", UsersRound),
          page("backup", "ios_page_backup", "ios_page_backup_summary", Archive),
          { link: { path: "/sync" }, title: "ios_page_sync", summary: "ios_page_sync_summary", icon: MonitorSmartphone },
          page("history", "settings_history_privacy", "ios_page_history_summary", History),
          page("downloads", "ios_page_downloads", "ios_page_downloads_summary", Download),
        ],
      },
      {
        title: "ios_section_system",
        rows: [
          page("notifications", "settings_group_notifications", "ios_page_notifications_summary", Bell),
          page("network", "ios_page_network", "ios_page_network_summary", Globe),
          page("wellbeing", "ios_page_wellbeing", "ios_page_wellbeing_summary", Hourglass),
          page("security", "ios_page_security", "ios_app_lock", Lock),
        ],
      },
      {
        title: "settings_about",
        rows: [
          page("about", "ios_page_about", "ios_page_about_summary", Info),
          { link: { action: "restartTutorial" }, title: "ios_tutorial_restart", summary: "ios_tutorial_restart_summary", icon: Compass },
          { link: { path: "/settings/diagnostics" }, title: "ios_page_diagnostics", summary: "ios_page_diagnostics_summary", icon: Bug },
          page("about", "settings_check_for_updates", "ios_updates_summary", RefreshCw),
          { link: { path: "/support" }, title: "ios_page_support", summary: "ios_page_support_summary", icon: HandHeart },
        ],
      },
    ],
  },

  taste: { title: "ios_page_taste", sections: [TastePage] },
  topics: { title: "ios_page_topics", sections: [TopicsPage] },

  appearance: {
    title: "settings_appearance",
    sources: [AppearanceTab, ContentTab, MusicTab, AppearanceRows],
    cards: [
      {
        title: "ios_section_style",
        rows: [
          page("theme", "ios_page_theme", "ios_page_theme_summary", SunMoon),
          page("appicon", "settings_app_icon", "ios_page_app_icon_summary", AppWindow),
          "settings_app_font",
          "font_choose_file",
          "ios_loading_animation",
          "ios_scrolling_text",
          "ios_haptics",
        ],
      },
      {
        title: "settings_group_layout",
        rows: [
          page("navbar", "ios_page_navbar", "ios_page_navbar_summary", PanelBottom),
          "settings_grid_columns",
          "settings_music_artwork_size",
          "settings_app_logo",
          "settings_interface_zoom",
        ],
      },
      {
        title: "ios_section_cards",
        rows: ["ios_card_feedback", "ios_playlist_card_color", "settings_show_watch_progress", "ios_thumbnail_size", "settings_video_thumbnails", "settings_video_title_lines"],
      },
      {
        title: "player_menu_more",
        rows: [
          page("playerlook", "settings_group_player_appearance", "ios_page_playerlook_summary", SlidersHorizontal),
          "settings_expressive_sliders",
          "settings_highlight_new",
          "settings_highlight_new_days",
        ],
      },
    ],
  },
  theme: {
    title: "ios_page_theme",
    parent: "appearance",
    sources: [AppearanceTab],
    cards: [
      {
        title: "ios_section_mode",
        rows: ["settings_theme_follow_system", "settings_theme_light_mode", "settings_theme_dark_mode", "settings_theme_dark_style"],
      },
    ],
    sections: [ThemePalettes],
  },
  appicon: {
    title: "settings_app_icon",
    parent: "appearance",
    sections: [AppIconPicker],
  },
  navbar: {
    title: "ios_page_navbar",
    parent: "appearance",
    sources: [ContentTab, AppearanceRows],
    cards: [
      {
        title: "settings_group_nav_tabs",
        rows: [
          "ios_tab_home",
          "ios_tab_shorts",
          "settings_music_tab",
          "ios_tab_subscriptions",
          "ios_tab_library",
          "settings_start_page",
        ],
      },
      { title: "ios_section_style", rows: ["ios_bar_colours", "ios_tab_labels", "ios_hide_nav_on_scroll"] },
    ],
  },
  playerlook: {
    title: "settings_group_player_appearance",
    parent: "appearance",
    sources: [PlayerTab, MusicTab, LyricsTab, QualityRows, MusicRows],
    cards: [
      { title: "ios_section_seek_bar", rows: ["settings_idle_progress", "settings_frame_step"] },
      {
        title: "ios_section_music_player",
        rows: [
          "settings_music_player_background",
          "settings_hide_music_artwork",
          "settings_animated_artwork",
          "ios_music_video_covers",
          "ios_player_lyric_line",
          "settings_music_artwork_control_colors",
          "settings_music_plain_control_colors",
          "ios_colored_song_title",
          "settings_music_split_transport",
          "settings_music_seek_bar",
          "settings_music_player_follow_light_theme",
        ],
      },
      {
        title: "music_lyrics",
        rows: [
          "lyrics_alignment",
          "lyrics_background",
          "ios_lyrics_color",
          "lyrics_animation",
          "lyrics_glow",
          "lyrics_blur_other_lines",
          "lyrics_show_translation",
          "lyrics_show_romanization",
          "lyrics_romanization_only",
          "lyrics_auto_romanize",
          "lyrics_keep_screen_on",
        ],
      },
      {
        title: "ios_section_video_player",
        rows: [
          "settings_adaptive_player",
          "settings_ambient_mode",
          "settings_ambient_glow",
          "ios_grouped_quality",
          "settings_controls_shade",
          "settings_feedback_animations",
          "settings_fullscreen_title",
          "settings_paid_promotion",
          "settings_end_screens",
          "settings_end_screens_hidden",
          "settings_description_tint",
        ],
      },
      { title: "settings_group_mini_player", rows: ["settings_mini_player_size", "settings_skip_controls", "settings_next_previous"] },
    ],
  },
  language: {
    title: "settings_language_region",
    sources: [LanguageTab, LanguageRows],
    cards: [
      { title: "ios_section_app", rows: ["settings_app_language"] },
      {
        title: "ios_section_content",
        rows: ["settings_content_language", "settings_trending_region", "settings_region_picker", "settings_original_titles"],
      },
      {
        title: "ios_section_translation",
        rows: ["ios_translate_with", "ios_translate_to"],
      },
    ],
  },

  carplay: {
    title: "ios_page_carplay",
    sources: [CarPlayRows],
    cards: [{ rows: ["ios_carplay_audio_only"] }],
    sections: [CarPlayGuide],
  },
  watchbuttons: { title: "ios_page_watch_buttons", parent: "playback", sections: [WatchButtonOrder] },
  playback: {
    title: "ios_page_playback",
    sources: [PlayerTab, ContentTab, MusicTab, LyricsTab, QualityTab, PlaybackRows, ResumeRewindRows, MusicRows],
    cards: [
      {
        title: "settings_group_playback",
        rows: [
          "ios_downloaded_playback",
          "settings_start_paused",
          "ios_tilt_fullscreen",
          "settings_autoplay",
          "settings_queue_autoplay",
          "settings_autoplay_delay",
          "settings_loop_every_video",
          "ios_resume_rewind",
          "ios_resume_rewind_min_pause",
        ],
      },
      {
        title: "ios_section_sound",
        rows: ["music_equalizer", "settings_video_loudness", "music_loudness_normalization", "settings_stable_volume"],
      },
      {
        title: "settings_group_speed",
        rows: [
          "settings_remember_speed",
          "settings_speed_per_channel",
          "settings_music_normal_speed",
          "settings_default_speed",
          "settings_shorts_speed",
          "music_playback_speed",
          "settings_custom_speed_presets",
          "settings_speed_values",
          "settings_speed_slider",
          "settings_long_press_speed",
        ],
      },
      {
        title: "ios_section_gestures",
        rows: [
          "settings_seek_interval",
          "ios_brightness_gesture",
          "ios_volume_gesture",
          "ios_pinch_zoom",
          "settings_controls_hide_delay",
        ],
      },
      {
        title: "settings_group_player_buttons",
        rows: [
          "settings_button_captions",
          "settings_pip_toggle",
          "settings_button_autoplay",
          "settings_button_comments",
          "settings_button_sponsorblock",
          "settings_button_next_previous",
          "settings_button_queue",
          "settings_button_live_chat",
          "settings_button_quality",
          "settings_button_speed",
          "settings_button_play_on",
        ],
      },
      { title: "ios_section_pip", rows: ["settings_auto_pip", "settings_mini_continue_watching"] },
      {
        title: "ios_section_captions",
        rows: [
          "settings_audio_track_language",
          "settings_closed_captions",
          "settings_subtitles_videos",
          "settings_subtitles_shorts",
          "settings_preferred_language",
          "settings_font_size",
          "settings_bold_subtitles",
        ],
      },
      {
        title: "settings_group_watch_page",
        rows: [
          page("watchbuttons", "ios_page_watch_buttons", "ios_page_watch_buttons_summary"),
          "settings_video_category",
          "settings_related_videos",
          "settings_comments",
          "settings_comment_gifs",
          "settings_live_chat",
          "settings_ai_summaries",
        ],
      },
      {
        title: "ios_section_shorts_player",
        rows: ["settings_disable_shorts_player", "settings_shorts_playback_mode", "settings_shorts_auto_scroll_seconds"],
      },
      {
        title: "music",
        rows: [
          "music_crossfade",
          "settings_music_crossfade_length",
          "settings_crossfade_auto",
          "settings_crossfade_skip",
          "settings_crossfade_albums",
          "settings_crossfade_curve",
          "ios_song_gap",
          "ios_fade_on_pause",
          "music_autoplay",
          "ios_radio_similar",
          "settings_pause_when_muted",
          "settings_music_restore_queue",
          "settings_music_resume_long_tracks",
          "settings_open_music_player_on_play",
          "settings_music_queue_swipe_left",
          "settings_music_queue_swipe_right",
          page("lyricsproviders", "settings_lyrics_providers"),
          "lyrics_in_media_controls",
          "lyrics_in_media_controls_timing",
          "lyrics_sponsorblock_timing",
        ],
      },
      { title: "ios_section_advanced", rows: [page("buffer", "ios_page_buffer", "settings_buffering_strategy_desc")] },
    ],
  },
  lyricsproviders: { title: "settings_lyrics_providers", parent: "playback", sections: [LyricsProvidersBlock] },
  buffer: {
    title: "ios_page_buffer",
    parent: "playback",
    sources: [NetworkTab],
    cards: [
      {
        rows: [
          "settings_buffering_strategy",
          "settings_min_buffer",
          "settings_max_buffer",
          "settings_startup_prebuffer",
          "settings_rebuffer_recovery",
        ],
      },
    ],
  },
  quality: {
    title: "player_menu_quality",
    sources: [QualityRows, MusicTab],
    cards: [
      {
        title: "ios_section_video_resolution",
        rows: [
          "ios_quality_wifi",
          "ios_quality_mobile",
          "ios_quality_remember",
          "ios_quality_lower_small",
          "ios_quality_limit_fps",
          "ios_quality_sizes",
        ],
      },
      { title: "ios_section_video_codec", content: CodecChoice, rows: ["ios_codec_fallback"] },
      { title: "shorts", rows: ["ios_shorts_quality_wifi", "ios_shorts_quality_mobile"] },
      { title: "music", rows: ["settings_music_audio_quality"] },
    ],
  },
  content: {
    title: "ios_page_content",
    sources: [ContentTab, SubscriptionsTab, ContentRows],
    cards: [
      {
        title: "home",
        rows: [
          "settings_home_feed",
          "settings_home_refresh_on_reselect",
          "settings_continue_watching",
          "ios_home_autoplay",
          "ios_hide_members_only",
          "settings_home_shorts_shelf",
          "settings_home_subscriptions",
          "settings_home_max_age",
          "settings_hide_watched_home",
        ],
      },
      {
        title: "music",
        rows: ["settings_show_music_content", page("musichome", "settings_group_music_home", "ios_page_musichome_summary")],
      },
      { title: "library", rows: [page("libraryhome", "settings_group_library_sections", "ios_page_library_summary")] },
      {
        title: "subscriptions",
        rows: [
          "settings_show_videos",
          "settings_show_shorts",
          "settings_show_live",
          "settings_subs_posts_chip",
          "settings_subs_organize",
          "settings_subs_ungrouped",
          "settings_subs_collaborations",
          "settings_hide_watched_subscriptions",
          "settings_hide_unplayable",
          "settings_refresh_startup",
          "settings_subs_checked_count",
        ],
      },
      {
        title: "shorts",
        rows: ["settings_show_shorts_content", "settings_shorts_shelf", "settings_channel_shorts_tab", "settings_hide_watched_shorts"],
        content: ShortsAllowlistPanel,
      },
      { title: "watch_later", rows: ["settings_remove_watched_watch_later"] },
      { title: "settings_group_watched_videos", rows: ["settings_hide_seen", "settings_watched_threshold"] },
      { title: "settings_notes", rows: ["settings_notes", "settings_channel_notes", "settings_video_notes"] },
      { title: "settings_group_blocked", rows: ["settings_blocked_mode"], content: BlockedKeywordsPanel },
      { title: "settings_group_titles", rows: [page("titles", "settings_group_titles", "settings_titles_enabled_desc")] },
    ],
  },
  musichome: { title: "settings_group_music_home", parent: "content", sections: [MusicHomeSettings] },
  libraryhome: { title: "settings_group_library_sections", parent: "content", sections: [LibrarySectionsGroup] },
  titles: {
    title: "settings_group_titles",
    parent: "content",
    sections: [TitlesSettingsGroup, TitlesPlaybackSettingsGroup, TitlesDownloadSettingsGroup, MediaSourcesSettings],
  },
  integrations: {
    title: "extensions_integrations",
    sources: [ExtensionsPage, IntegrationRows, ArtistFactsSetting],
    cards: [
      {
        title: "extensions_sponsor_block",
        rows: ["extensions_sponsor_block", "ios_sponsorblock_starts_off", page("sponsorblock", "ios_page_sponsorblock", "ios_page_sponsorblock_summary"), "extensions_submit_segments"],
      },
      {
        title: "ios_section_scrobbling",
        rows: [page("scrobbling", "ios_page_scrobbling", "ios_page_scrobbling_summary"), "settings_music_artist_facts"],
      },
      {
        title: "extensions_de_arrow",
        rows: [
          "extensions_de_arrow",
          "extensions_de_arrow_random_frame",
          "ios_dearrow_titles_only",
          "extensions_de_arrow_thumbnails_only",
          "extensions_de_arrow_badge",
        ],
      },
      { title: "ios_page_aicontent", rows: [page("aicontent", "ios_page_aicontent", "ios_page_aicontent_summary")] },
      { title: "extensions_return_dislike", rows: ["extensions_return_dislike"] },
    ],
  },
  sponsorblock: { title: "ios_page_sponsorblock", parent: "integrations", sections: [SponsorBlockDetails] },
  aicontent: { title: "ios_page_aicontent", parent: "integrations", sections: [AiListSettings] },
  scrobbling: { title: "ios_section_scrobbling", parent: "integrations", sections: [ScrobblingSection] },

  profiles: { title: "settings_profiles", sections: [ProfilesTab] },
  backup: {
    title: "ios_page_backup",
    sources: [DataTab],
    cards: [
      { title: "settings_export", rows: ["settings_export_data", "settings_export_history", "settings_export_newpipe"] },
      { title: "settings_import", rows: [{ link: { path: "/settings/import" }, title: "settings_import_restore", summary: "settings_import_restore_desc" }] },
      {
        title: "settings_group_auto_backup",
        rows: ["settings_backup_frequency", "settings_backup_scope", "settings_backup_folder", "settings_backup_last_run", "settings_backup_run_now"],
      },
      { title: "ios_section_reset", rows: ["settings_clear_cache", "settings_reset_profile"] },
    ],
  },
  history: {
    title: "settings_history_privacy",
    sources: [PrivacyTab],
    cards: [
      { title: "history", rows: ["settings_pause_watch_history"] },
      {
        title: "settings_group_search_history",
        rows: [
          "settings_pause_search_history",
          "settings_pause_search_suggestions",
          "settings_search_history_size",
          "settings_clear_search_history",
        ],
      },
      {
        title: "settings_auto_delete_search_history",
        rows: ["settings_auto_delete_search_history", "settings_search_history_retention"],
      },
    ],
  },
  downloads: {
    title: "ios_page_downloads",
    sources: [DownloadsTab, DownloadRows],
    cards: [
      {
        title: "ios_section_download_defaults",
        rows: [
          "settings_download_quality",
          "settings_download_codec",
          "settings_download_music_quality",
          "ios_download_ask",
          "settings_download_subtitles",
          "settings_download_poster_sidecar",
          "settings_download_lyrics_file",
          "settings_auto_download_likes",
          "settings_auto_download_opened",
          "ios_download_wifi_only",
        ],
      },
      {
        title: "settings_group_performance",
        rows: ["settings_download_concurrency", "settings_parallel_fragments", "settings_concurrent_threads"],
      },
      {
        title: "library",
        rows: [
          page("localmedia", "settings_group_local_media", "settings_local_media_folders_desc"),
          "settings_find_earlier_downloads",
          "settings_retag_downloads",
        ],
      },
      { title: "ios_section_storage", rows: [page("cache", "settings_group_cache", "ios_page_cache_summary")] },
    ],
  },
  localmedia: { title: "settings_group_local_media", parent: "downloads", sections: [LocalMediaSettings] },
  cache: { title: "settings_group_cache", parent: "downloads", sections: [CacheGroup] },

  notifications: {
    title: "settings_group_notifications",
    sources: [SubscriptionsTab, DownloadsTab, NotificationRows],
    cards: [
      {
        title: "ios_section_types",
        rows: ["settings_notifications_enabled", "settings_notif_shorts", "settings_download_notifications", "ios_screen_time_reminders"],
      },
      { title: "ios_section_check", footer: "ios_check_footer", rows: ["settings_notification_interval"] },
      { title: "player_menu_more", rows: ["ios_system_notifications"] },
    ],
  },
  network: {
    title: "ios_page_network",
    sources: [NetworkTab, PlayerTab],
    cards: [
      {
        title: "settings_group_proxy",
        rows: [
          "settings_enable_proxy",
          "settings_proxy_protocol",
          "settings_proxy_host",
          "settings_proxy_port",
          "settings_proxy_username",
          "settings_proxy_password",
        ],
      },
      {
        title: "settings_group_playback_sources",
        rows: ["settings_stream_client", "settings_remote_signature_fallback", "settings_prefer_ipv4", "settings_media_encrypted_dns"],
      },
    ],
  },
  wellbeing: {
    title: "ios_page_wellbeing",
    sources: [WellbeingTab, WellbeingRows],
    cards: [
      { title: "ios_section_watch_time", content: WatchTimeCard },
      {
        title: "ios_section_time_tools",
        footer: "ios_daily_limit_footer",
        rows: [
          "bedtime_reminder_title",
          "bedtime_start_title",
          "bedtime_end_title",
          "break_reminder_title",
          "frequency_dialog_title",
          "ios_daily_limit",
          "ios_daily_limit_time",
        ],
      },
    ],
  },
  security: {
    title: "ios_page_security",
    sources: [SecurityRows],
    cards: [{ title: "ios_app_lock", footer: "ios_app_lock_footer", rows: ["ios_app_lock", "ios_app_lock_after", "ios_app_lock_hide"] }],
  },
  about: { title: "ios_page_about", sections: [AboutTab, DeviceInfoCard] },
};

/**
 * Upstream's rows that iOS has no use for. Anything else upstream adds has to find a place above:
 * pages.test.ts fails on a row that is in neither.
 */
export const NOT_ON_IOS: ReadonlySet<StringKey> = new Set<StringKey>([
  // Linux's graphics stack.
  "settings_graphics_compat",
  "settings_page_painting",
  "graphics_try_faster",
  "settings_seek_frame_hold",
  // Windows, the pointer, the keyboard and the desktop's own shell.
  "settings_window_buttons",
  "settings_show_scrollbars",
  "settings_scrollbar_size",
  "theme_file",
  "settings_play_several_windows",
  "settings_volume_boost",
  "settings_double_click_seek",
  "settings_player_wheel",
  "settings_pip_separate_window",
  "settings_pip_always_on_top",
  "settings_pip_on_minimize",
  "settings_hover_previews",
  "settings_tabs_enabled",
  "settings_tab_layout",
  "settings_button_volume",
  "settings_button_chapters",
  "settings_button_screenshot",
  "settings_button_theater",
  "settings_button_fill_window",
  "settings_button_fullscreen",
  "settings_global_media_keys",
  "settings_trackpad_gestures",
  "settings_single_key_shortcuts",
  "settings_shortcuts_search",
  "settings_music_tray",
  "music_side_pane_cover_colors",
  "settings_open_links",
  "settings_open_in_flow_bookmark",
  "settings_subs_sidebar_groups",
  "settings_watch_layout",
  "discord_title",
  "settings_auto_update",
  "settings_check_for_updates",
  // Folders are the app's own on iOS; a finished download is saved from the share sheet.
  "settings_video_download_folder",
  "settings_music_download_folder",
  "settings_thumbnail_download_folder",
  // The native top bar and mini player draw these themselves.
  "settings_topbar_profile",
  "settings_topbar_deep_flow",
  "settings_music_sleep_timer_button",
  "mini_player_style",
  "mini_bar_background",
  "mini_bar_buttons",
  "mini_bar_width",
  "mini_cover_ring",
  "mini_bar_progress",
  "mini_bar_time",
  "lyrics_in_mini_player",
  "mini_cover_tap",
  "mini_bar_swipe_left",
  "mini_bar_swipe_right",
  // The bottom bar keeps to Home, Music, Subs and Library; Shorts and Explore open from Home.
  "settings_shorts_tab",
  "settings_categories_tab",
  // Replaced by the rows on the Quality page, which know Wi-Fi from mobile data and each codec's state.
  "settings_default_resolution",
  "settings_preferred_codec",
  "settings_shorts_resolution",
  "settings_fast_quality_switch",
  "settings_quality_names",
  // Counts and shortcuts that the pages above already lead to.
  "settings_history_records",
  "settings_subscriptions_count",
  "settings_diagnostics",
]);

/** The page that shows each of upstream's categories, for links that name one. */
export const PAGE_OF_CATEGORY: Record<SettingsCategory, IosPageId> = {
  appearance: "appearance",
  profiles: "profiles",
  player: "playback",
  keyboard: "home",
  music: "playback",
  lyrics: "playerlook",
  content: "content",
  subscriptions: "content",
  privacy: "history",
  wellbeing: "wellbeing",
  taste: "taste",
  quality: "quality",
  network: "network",
  language: "language",
  downloads: "downloads",
  data: "backup",
  about: "about",
  extensions: "integrations",
};

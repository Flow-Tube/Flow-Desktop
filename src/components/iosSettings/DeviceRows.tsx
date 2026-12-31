import { useState } from "react";
import { Loader2 } from "lucide-react";

import { CONTENT_LANGUAGE_OPTIONS } from "../../lib/contentLanguages";
import { isLastVisibleBottomTab } from "../../lib/adaptive/navTabVisibility";
import { getPlural, getString, type StringKey } from "../../lib/i18n/index";
import { authenticateOwner, openNotificationSettings } from "../../lib/iosDevice";
import { useNativeCodecSupport } from "../../lib/nativeCodecs";
import { qualityTier } from "../../lib/qualityTier";
import { SETTINGS, type SettingKey } from "../../lib/settings/schema";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { spentTimeLabel } from "../../lib/recap/recapFormat";
import { useUiStore } from "../../store/useUiStore";
import { SettingItem } from "../settings/SettingItem";
import { Select, type SelectOption } from "../ui/Select";
import { ToggleSwitch } from "../ui/ToggleSwitch";

function SwitchRow({ setting, title, summary, disabled }: { setting: SettingKey; title: StringKey; summary?: StringKey; disabled?: boolean }) {
  const [on, setOn] = useBoolPref(setting);
  return (
    <SettingItem rowId={title} title={getString(title)} description={summary && getString(summary)} disabled={disabled}>
      <ToggleSwitch checked={on} onChange={setOn} disabled={disabled} />
    </SettingItem>
  );
}

function ChoiceRow({ setting, title, summary, options, disabled }: {
  setting: SettingKey;
  title: StringKey;
  summary?: StringKey;
  options: SelectOption[];
  disabled?: boolean;
}) {
  const [value, setValue] = usePreference(setting);
  return (
    <SettingItem rowId={title} title={getString(title)} description={summary && getString(summary)} disabled={disabled}>
      <Select value={value} onChange={setValue} options={options} disabled={disabled} />
    </SettingItem>
  );
}

const qualityOptions = (heights: number[]): SelectOption[] => [
  { value: "Auto", label: getString("quality_auto") },
  ...heights.map((height) => {
    const tier = qualityTier(height);
    return { value: `${height}p`, label: tier ? `${height}p (${tier})` : `${height}p` };
  }),
];

const VIDEO_HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144];
const SHORTS_HEIGHTS = [1080, 720, 480, 360, 240];

export function QualityRows() {
  const support = useNativeCodecSupport();
  return (
    <>
      <ChoiceRow setting={SETTINGS.DEFAULT_QUALITY_WIFI} title="ios_quality_wifi" summary="ios_quality_wifi_summary" options={qualityOptions(VIDEO_HEIGHTS)} />
      <ChoiceRow setting={SETTINGS.DEFAULT_QUALITY_CELLULAR} title="ios_quality_mobile" options={qualityOptions(VIDEO_HEIGHTS)} />
      <SwitchRow setting={SETTINGS.REMEMBER_VIDEO_QUALITY} title="ios_quality_remember" summary="ios_quality_remember_summary" />
      <SwitchRow setting={SETTINGS.LOWER_QUALITY_IN_MINI_PLAYER} title="ios_quality_lower_small" summary="ios_quality_lower_small_summary" />
      <SwitchRow setting={SETTINGS.LIMIT_30_FPS} title="ios_quality_limit_fps" summary="ios_quality_limit_fps_summary" />
      <SwitchRow setting={SETTINGS.QUALITY_MENU_SIZES} title="ios_quality_sizes" summary="ios_quality_sizes_summary" />
      <SwitchRow setting={SETTINGS.GROUPED_QUALITY_MENU} title="ios_grouped_quality" summary="ios_grouped_quality_summary" />
      <ChoiceRow
        setting={SETTINGS.FALLBACK_VIDEO_CODEC}
        title="ios_codec_fallback"
        summary="ios_codec_fallback_summary"
        options={[
          { value: "Auto", label: getString("quality_auto") },
          { value: "H.264", label: "H.264" },
          { value: "VP9", label: "VP9", disabled: !support.vp9 },
        ]}
      />
      <ChoiceRow setting={SETTINGS.SHORTS_QUALITY_WIFI} title="ios_shorts_quality_wifi" options={qualityOptions(SHORTS_HEIGHTS)} />
      <ChoiceRow setting={SETTINGS.SHORTS_QUALITY_CELLULAR} title="ios_shorts_quality_mobile" options={qualityOptions(SHORTS_HEIGHTS)} />
    </>
  );
}

export function PlaybackRows() {
  return (
    <>
      <ChoiceRow
        setting={SETTINGS.DOWNLOADED_VIDEO_PLAYBACK}
        title="ios_downloaded_playback"
        summary="ios_downloaded_playback_summary"
        options={[
          { value: "offline", label: getString("ios_downloaded_playback_offline") },
          { value: "stream", label: getString("ios_downloaded_playback_stream") },
        ]}
      />
      <SwitchRow setting={SETTINGS.TILT_FULLSCREEN} title="ios_tilt_fullscreen" summary="ios_tilt_fullscreen_summary" />
      <SwitchRow setting={SETTINGS.BRIGHTNESS_GESTURE} title="ios_brightness_gesture" summary="ios_brightness_gesture_summary" />
      <SwitchRow setting={SETTINGS.VOLUME_GESTURE} title="ios_volume_gesture" summary="ios_volume_gesture_summary" />
      <SwitchRow setting={SETTINGS.PINCH_ZOOM} title="ios_pinch_zoom" summary="ios_pinch_zoom_summary" />
    </>
  );
}

const secondsLabel = (seconds: number) =>
  seconds < 60 ? getString("ios_seconds", seconds) : getPlural("ios_minutes", seconds / 60);

const REWIND_SECONDS = [0, 5, 10, 15, 20, 30];
const REWIND_MIN_PAUSES = [0, 15, 30, 60, 120, 300];

/** Jumping back a little when a paused video goes on. */
export function ResumeRewindRows() {
  const [seconds] = usePreference(SETTINGS.RESUME_REWIND_SECONDS);
  return (
    <>
      <ChoiceRow
        setting={SETTINGS.RESUME_REWIND_SECONDS}
        title="ios_resume_rewind"
        summary="ios_resume_rewind_summary"
        options={REWIND_SECONDS.map((value) => ({ value: String(value), label: value === 0 ? getString("ios_off") : secondsLabel(value) }))}
      />
      <ChoiceRow
        setting={SETTINGS.RESUME_REWIND_MIN_PAUSE}
        title="ios_resume_rewind_min_pause"
        summary="ios_resume_rewind_min_pause_summary"
        disabled={seconds === "0"}
        options={REWIND_MIN_PAUSES.map((value) => ({
          value: String(value),
          label: value === 0 ? getString("ios_resume_rewind_any_pause") : secondsLabel(value),
        }))}
      />
    </>
  );
}

const SONG_GAPS = [0, 1, 2, 3, 5, 10, 15];

export function MusicRows() {
  return (
    <>
      <ChoiceRow
        setting={SETTINGS.MUSIC_SONG_GAP_SECONDS}
        title="ios_song_gap"
        summary="ios_song_gap_summary"
        options={SONG_GAPS.map((value) => ({ value: String(value), label: value === 0 ? getString("ios_off") : getPlural("ios_seconds_long", value) }))}
      />
      <SwitchRow setting={SETTINGS.MUSIC_FADE_ON_PAUSE} title="ios_fade_on_pause" summary="ios_fade_on_pause_summary" />
      <SwitchRow setting={SETTINGS.MUSIC_RADIO_SIMILAR} title="ios_radio_similar" summary="ios_radio_similar_summary" />
      <SwitchRow setting={SETTINGS.MUSIC_PLAYER_LYRIC_LINE} title="ios_player_lyric_line" summary="ios_player_lyric_line_summary" />
      <ChoiceRow
        setting={SETTINGS.MUSIC_LYRICS_COLOR}
        title="ios_lyrics_color"
        summary="ios_lyrics_color_summary"
        options={[
          { value: "neutral", label: getString("ios_lyrics_color_neutral") },
          { value: "artwork", label: getString("ios_lyrics_color_artwork") },
          { value: "controls", label: getString("ios_lyrics_color_controls") },
        ]}
      />
      <SwitchRow setting={SETTINGS.MUSIC_COLORED_TITLE} title="ios_colored_song_title" summary="ios_colored_song_title_summary" />
      <SwitchRow setting={SETTINGS.MUSIC_VIDEO_COVERS} title="ios_music_video_covers" summary="ios_music_video_covers_summary" />
    </>
  );
}

export function ContentRows() {
  return (
    <>
      <SwitchRow setting={SETTINGS.HOME_AUTOPLAY} title="ios_home_autoplay" summary="ios_home_autoplay_summary" />
      <SwitchRow setting={SETTINGS.HIDE_MEMBERS_ONLY} title="ios_hide_members_only" summary="ios_hide_members_only_summary" />
    </>
  );
}

export function IntegrationRows() {
  return (
    <>
      <SwitchRow setting={SETTINGS.SPONSORBLOCK_STARTS_OFF} title="ios_sponsorblock_starts_off" summary="ios_sponsorblock_starts_off_summary" />
      <SwitchRow setting={SETTINGS.DEARROW_TITLES_ONLY} title="ios_dearrow_titles_only" summary="ios_dearrow_titles_only_summary" />
    </>
  );
}

export function CarPlayRows() {
  return <SwitchRow setting={SETTINGS.CARPLAY_AUDIO_ONLY} title="ios_carplay_audio_only" summary="ios_carplay_audio_only_summary" />;
}

function LoadingAnimationRow() {
  const [value, setValue] = usePreference(SETTINGS.LOADING_ANIMATION);
  return (
    <SettingItem
      rowId="ios_loading_animation"
      title={getString("ios_loading_animation")}
      description={getString("ios_loading_animation_summary")}
    >
      <div className="flex items-center gap-2.5">
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" aria-hidden="true" />
        <Select
          value={value}
          onChange={setValue}
          options={[
            { value: "spinner", label: getString("ios_loading_animation_spinner") },
            { value: "sweep", label: getString("ios_loading_animation_sweep") },
            { value: "pulse", label: getString("ios_loading_animation_pulse") },
            { value: "dots", label: getString("ios_loading_animation_dots") },
          ]}
        />
      </div>
    </SettingItem>
  );
}

export function AppearanceRows() {
  const [homeTab, setHomeTab] = useBoolPref(SETTINGS.HOME_NAV_TAB_ENABLED, true);
  const [shortsContent] = useBoolPref(SETTINGS.SHORTS_CONTENT_ENABLED, true);
  const [shortsTab, setShortsTab] = useBoolPref(SETTINGS.SHORTS_NAV_TAB_ENABLED, false);
  const [musicContent] = useBoolPref(SETTINGS.MUSIC_CONTENT_ENABLED, true);
  const [musicTab] = useBoolPref(SETTINGS.MUSIC_NAVIGATION_ENABLED, true);
  const [subsTab, setSubsTab] = useBoolPref(SETTINGS.SUBSCRIPTIONS_NAV_TAB_ENABLED, true);
  const [libraryTab, setLibraryTab] = useBoolPref(SETTINGS.LIBRARY_NAV_TAB_ENABLED, true);
  const tabFlags = {
    home: homeTab,
    shorts: shortsContent && shortsTab,
    music: musicContent && musicTab,
    subscriptions: subsTab,
    library: libraryTab,
  };
  const homeLocked = isLastVisibleBottomTab(tabFlags, "home");
  const shortsLocked = isLastVisibleBottomTab(tabFlags, "shorts");
  const subsLocked = isLastVisibleBottomTab(tabFlags, "subscriptions");
  const libraryLocked = isLastVisibleBottomTab(tabFlags, "library");

  return (
    <>
      <SettingItem
        rowId="ios_tab_home"
        title={getString("ios_tab_home")}
        description={getString(homeLocked ? "ios_tab_last_required" : "ios_tab_home_summary")}
        disabled={homeLocked}
      >
        <ToggleSwitch checked={homeTab} onChange={setHomeTab} disabled={homeLocked} />
      </SettingItem>
      <SettingItem
        rowId="ios_tab_shorts"
        title={getString("ios_tab_shorts")}
        description={getString(shortsLocked ? "ios_tab_last_required" : "ios_tab_shorts_summary")}
        disabled={!shortsContent || shortsLocked}
      >
        <ToggleSwitch checked={shortsTab} onChange={setShortsTab} disabled={!shortsContent || shortsLocked} />
      </SettingItem>
      <SettingItem
        rowId="ios_tab_subscriptions"
        title={getString("ios_tab_subscriptions")}
        description={getString(subsLocked ? "ios_tab_last_required" : "ios_tab_subscriptions_summary")}
        disabled={subsLocked}
      >
        <ToggleSwitch checked={subsTab} onChange={setSubsTab} disabled={subsLocked} />
      </SettingItem>
      <SettingItem
        rowId="ios_tab_library"
        title={getString("ios_tab_library")}
        description={getString(libraryLocked ? "ios_tab_last_required" : "ios_tab_library_summary")}
        disabled={libraryLocked}
      >
        <ToggleSwitch checked={libraryTab} onChange={setLibraryTab} disabled={libraryLocked} />
      </SettingItem>
      <SwitchRow setting={SETTINGS.DEEP_FLOW_ON_SEARCH} title="ios_deep_flow_on_search" summary="ios_deep_flow_on_search_summary" />
      <LoadingAnimationRow />
      <SwitchRow setting={SETTINGS.SCROLLING_TEXT} title="ios_scrolling_text" summary="ios_scrolling_text_summary" />
      <SwitchRow setting={SETTINGS.HAPTICS} title="ios_haptics" summary="ios_haptics_summary" />
      <SwitchRow setting={SETTINGS.CARD_FEEDBACK_BUTTONS} title="ios_card_feedback" summary="ios_card_feedback_summary" />
      <ChoiceRow
        setting={SETTINGS.PLAYLIST_CARD_COLOR}
        title="ios_playlist_card_color"
        summary="ios_playlist_card_color_summary"
        options={[
          { value: "artwork", label: getString("ios_playlist_card_color_artwork") },
          { value: "soft", label: getString("ios_playlist_card_color_soft") },
          { value: "theme", label: getString("ios_playlist_card_color_theme") },
        ]}
      />
      <ChoiceRow
        setting={SETTINGS.THUMBNAIL_SIZE}
        title="ios_thumbnail_size"
        summary="ios_thumbnail_size_summary"
        options={[
          { value: "compact", label: getString("settings_option_compact") },
          { value: "medium", label: getString("settings_option_medium") },
          { value: "large", label: getString("settings_option_large") },
        ]}
      />
      <ChoiceRow
        setting={SETTINGS.BAR_COLOURS}
        title="ios_bar_colours"
        summary="ios_bar_colours_summary"
        options={[
          { value: "theme", label: getString("ios_bar_colours_theme") },
          { value: "music", label: getString("ios_bar_colours_music") },
        ]}
      />
      <SwitchRow setting={SETTINGS.TAB_LABELS} title="ios_tab_labels" summary="ios_tab_labels_summary" />
      <SwitchRow setting={SETTINGS.HIDE_NAV_ON_SCROLL} title="ios_hide_nav_on_scroll" summary="ios_hide_nav_on_scroll_summary" />
    </>
  );
}

const TRANSLATION_LANGUAGE_OPTIONS: SelectOption[] = [
  { value: "en", label: "English" },
  ...CONTENT_LANGUAGE_OPTIONS,
];

export function LanguageRows() {
  const [provider] = usePreference(SETTINGS.TRANSLATION_PROVIDER);
  return (
    <>
      <ChoiceRow
        setting={SETTINGS.TRANSLATION_PROVIDER}
        title="ios_translate_with"
        summary="ios_translate_with_summary"
        options={[
          { value: "off", label: getString("ios_translate_provider_off") },
          { value: "google", label: getString("ios_translate_provider_google") },
          { value: "mymemory", label: getString("ios_translate_provider_mymemory") },
          { value: "lingva", label: getString("ios_translate_provider_lingva") },
          { value: "simplytranslate", label: getString("ios_translate_provider_simply") },
          { value: "libretranslate", label: getString("ios_translate_provider_libre") },
        ]}
      />
      <ChoiceRow
        setting={SETTINGS.TRANSLATION_TARGET_LANGUAGE}
        title="ios_translate_to"
        summary="ios_translate_to_summary"
        disabled={provider === "off"}
        options={[{ value: "app", label: getString("ios_translate_lang_app") }, ...TRANSLATION_LANGUAGE_OPTIONS]}
      />
    </>
  );
}

export function DownloadRows() {
  return (
    <>
      <SwitchRow setting={SETTINGS.DOWNLOAD_ASK_EVERY_TIME} title="ios_download_ask" summary="ios_download_ask_summary" />
      <SwitchRow setting={SETTINGS.DOWNLOAD_WIFI_ONLY} title="ios_download_wifi_only" summary="ios_download_wifi_only_summary" />
    </>
  );
}

export function NotificationRows() {
  return (
    <>
      <SwitchRow setting={SETTINGS.SCREEN_TIME_REMINDERS} title="ios_screen_time_reminders" summary="ios_screen_time_reminders_summary" />
      <SettingItem
        rowId="ios_system_notifications"
        title={getString("ios_system_notifications")}
        description={getString("ios_system_notifications_summary")}
        onSelect={openNotificationSettings}
      />
    </>
  );
}

const DAILY_LIMITS = ["15", "30", "45", "60", "90", "120", "180", "240"];

export function WellbeingRows() {
  const [limited] = useBoolPref(SETTINGS.DAILY_LIMIT);
  return (
    <>
      <SwitchRow setting={SETTINGS.DAILY_LIMIT} title="ios_daily_limit" summary="ios_daily_limit_summary" />
      {limited && (
        <ChoiceRow
          setting={SETTINGS.DAILY_LIMIT_MINUTES}
          title="ios_daily_limit_time"
          options={DAILY_LIMITS.map((minutes) => ({ value: minutes, label: spentTimeLabel(Number(minutes) * 60_000) }))}
        />
      )}
    </>
  );
}

const LOCK_DELAYS = ["0", "60", "300", "900", "1800"];

const lockDelayLabel = (seconds: string) =>
  seconds === "0" ? getString("ios_app_lock_after_immediately") : getPlural("ios_app_lock_after_minutes", Number(seconds) / 60);

export function SecurityRows() {
  const [locked, setLocked] = useBoolPref(SETTINGS.APP_LOCK);
  const [asking, setAsking] = useState(false);
  const showToast = useUiStore((state) => state.showToast);

  // Turning the lock on or off takes the same proof as opening the app, so nobody else can do either.
  const change = async (next: boolean) => {
    setAsking(true);
    const owner = await authenticateOwner(getString(next ? "ios_app_lock_turn_on" : "ios_app_lock_turn_off"));
    setAsking(false);
    if (owner === "owner") setLocked(next);
    if (owner === "failed") showToast({ variant: "error", message: getString("ios_app_lock_failed") });
    if (owner === "unavailable") {
      if (next) showToast({ variant: "error", message: getString("ios_app_lock_needs_passcode") });
      else setLocked(false);
    }
  };

  return (
    <>
      <SettingItem rowId="ios_app_lock" title={getString("ios_app_lock")} description={getString("ios_app_lock_summary")}>
        <ToggleSwitch checked={locked} onChange={(next) => void change(next)} disabled={asking} />
      </SettingItem>
      <ChoiceRow
        setting={SETTINGS.APP_LOCK_GRACE_SECONDS}
        title="ios_app_lock_after"
        summary="ios_app_lock_after_summary"
        disabled={!locked}
        options={LOCK_DELAYS.map((seconds) => ({ value: seconds, label: lockDelayLabel(seconds) }))}
      />
      <SwitchRow setting={SETTINGS.HIDE_IN_APP_SWITCHER} title="ios_app_lock_hide" summary="ios_app_lock_hide_summary" />
    </>
  );
}

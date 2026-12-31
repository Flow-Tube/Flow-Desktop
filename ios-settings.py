#!/usr/bin/env python3
"""Settings on iOS as Flow for Android groups them (src/components/iosSettings/), and what they switch.

Upstream's settings tabs stay the source of their rows: `SettingItem` and `SettingsGroup` learn to hand
a row to the page that wants it (slots.tsx), so nothing about a row is written twice. The settings only
iOS has are added to the schema here, with their texts from ios-strings/.

Run from the repository root LAST, after ios-codecs.py. Every edit is an exact-text replacement and the
script stops with an error if a snippet is not found.
"""
import glob
import json
import re
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-settings: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


def before(path, marker, added):
    replace(path, marker, added + marker)


def after(path, marker, added):
    replace(path, marker, marker + added)


# 1. Texts. Languages without their own show English, as everywhere in the app.
def merge_strings(source, target):
    with open(source, encoding="utf-8") as f:
        ours = json.load(f)
    with open(target, encoding="utf-8") as f:
        theirs = json.load(f)
    clash = sorted(set(ours) & set(theirs))
    if clash:
        sys.exit(f"ios-settings: {target} already has {clash}")
    with open(target, "w", encoding="utf-8", newline="\n") as f:
        json.dump({**theirs, **ours}, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"merged {source} into {target}")


# A phone isn't a computer, and has no pointer.
EN_WORDS = [(r"\b([Tt]his|[Yy]our) computer\b", r"\1 device"), (r"\bthis PC\b", "this device"), (r"after the pointer stops moving", "after your last tap")]
DE_WORDS = [
    (r"\b([Dd]iesem|[Dd]einem|[Dd]ein) Computer\b", r"\1 Gerät"),
    (r"\b([Dd]iesen) Computer\b", "dieses Gerät"),
    (r"\b([Dd]einen) Computer\b", "dein Gerät"),
    (r"\b([Dd]ieses|[Dd]eines) Computers\b", r"\1 Geräts"),
    # Machine translations that say something else: "waste" and "was played".
    (r'(_decline": )"Abfall"', r'\1"Ablehnen"'),
    (r': "Wiedergegeben"', ': "Abspielen"'),
]


def reword(target, words):
    with open(target, encoding="utf-8") as f:
        text = f.read()
    for pattern, wording in words:
        text = re.sub(pattern, wording, text)
    with open(target, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"reworded {target}")


reword("src/lib/i18n/strings.json", EN_WORDS)
reword("src/lib/i18n/locales/de.json", DE_WORDS)
merge_strings("ios-strings/en.json", "src/lib/i18n/strings.json")
merge_strings("ios-strings/de.json", "src/lib/i18n/locales/de.json")


def fill_strings(source, target):
    """Texts the app shares with the desktop, until it has its own translation of them."""
    with open(source, encoding="utf-8") as f:
        ours = json.load(f)
    with open(target, encoding="utf-8") as f:
        theirs = json.load(f)
    with open(target, "w", encoding="utf-8", newline="\n") as f:
        json.dump({**ours, **theirs}, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"filled {target} from {source}")


fill_strings("ios-strings/de-shared.json", "src/lib/i18n/locales/de.json")


def correct_strings(source, target):
    """Texts whose translation from the desktop is wrong, or says "Sie" where the app says "du"."""
    with open(source, encoding="utf-8") as f:
        ours = json.load(f)
    with open(target, encoding="utf-8") as f:
        theirs = json.load(f)
    with open(target, "w", encoding="utf-8", newline="\n") as f:
        json.dump({**theirs, **ours}, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"corrected {target} from {source}")


correct_strings("ios-strings/de-fixes.json", "src/lib/i18n/locales/de.json")

# 2. The settings only iOS has: (constant, key, area, default, allowed values or None for a switch, scope).
QUALITIES = "QUALITY_VALUES"
SETTINGS = [
    ("DEFAULT_QUALITY_CELLULAR", "default_quality_cellular", "quality", "720p", QUALITIES, "device"),
    ("SHORTS_QUALITY_CELLULAR", "shorts_quality_cellular", "quality", "480p", QUALITIES, "device"),
    ("FALLBACK_VIDEO_CODEC", "fallback_video_codec", "quality", "Auto", ["Auto", "H.264", "VP9"], "device"),
    ("REMEMBER_VIDEO_QUALITY", "remember_video_quality", "quality", False, None, "device"),
    ("LOWER_QUALITY_IN_MINI_PLAYER", "lower_quality_in_mini_player", "quality", False, None, "device"),
    ("LIMIT_30_FPS", "limit_30_fps", "quality", False, None, "device"),
    ("QUALITY_MENU_SIZES", "quality_menu_sizes", "quality", False, None, "device"),
    ("GROUPED_QUALITY_MENU", "grouped_quality_menu", "player", False, None, "device"),
    ("TILT_FULLSCREEN", "tilt_fullscreen_enabled", "player", True, None, "device"),
    ("DOWNLOADED_VIDEO_PLAYBACK", "downloaded_video_playback", "player", "offline", ["offline", "stream"], "device"),
    ("BRIGHTNESS_GESTURE", "brightness_gesture_enabled", "player", True, None, "device"),
    ("VOLUME_GESTURE", "volume_gesture_enabled", "player", True, None, "device"),
    ("PINCH_ZOOM", "pinch_zoom_enabled", "player", True, None, "device"),
    ("RESUME_REWIND_SECONDS", "resume_rewind_seconds", "player", "0", ["0", "5", "10", "15", "20", "30"], "device"),
    ("RESUME_REWIND_MIN_PAUSE", "resume_rewind_min_pause", "player", "30", ["0", "15", "30", "60", "120", "300"], "device"),
    ("SPONSORBLOCK_STARTS_OFF", "sponsorblock_starts_off", "extensions", False, None, "profile"),
    ("DEARROW_TITLES_ONLY", "dearrow_titles_only", "extensions", False, None, "profile"),
    ("HIDE_MEMBERS_ONLY", "hide_members_only", "content", False, None, "profile"),
    ("MUSIC_SONG_GAP_SECONDS", "music_song_gap_seconds", "player", "0", ["0", "1", "2", "3", "5", "10", "15"], "device"),
    ("MUSIC_FADE_ON_PAUSE", "music_fade_on_pause", "player", False, None, "device"),
    ("MUSIC_RADIO_SIMILAR", "music_radio_similar", "player", False, None, "profile"),
    ("MUSIC_PLAYER_LYRIC_LINE", "music_player_lyric_line", "player", False, None, "profile"),
    ("MUSIC_LYRICS_COLOR", "music_lyrics_color", "player", "neutral", ["artwork", "controls", "neutral"], "profile"),
    ("MUSIC_COLORED_TITLE", "music_colored_title", "player", False, None, "profile"),
    ("MUSIC_VIDEO_COVERS", "music_video_covers", "player", False, None, "device"),
    ("WATCH_BUTTONS", "watch_buttons", "player", "like,listen,share,save,download,note,-watched", "*", "profile"),
    ("HOME_AUTOPLAY", "home_autoplay", "content", False, None, "device"),
    ("BAR_COLOURS", "bar_colours", "appearance", "theme", ["theme", "music"], "device"),
    ("CARPLAY_AUDIO_ONLY", "carplay_audio_only_enabled", "player", True, None, "device"),
    ("APP_LOCK", "app_lock_enabled", "content", False, None, "device"),
    ("APP_LOCK_GRACE_SECONDS", "app_lock_grace_seconds", "content", "0", ["0", "60", "300", "900", "1800"], "device"),
    ("HIDE_IN_APP_SWITCHER", "hide_in_app_switcher", "content", False, None, "device"),
    ("DOWNLOAD_ASK_EVERY_TIME", "download_ask_every_time", "downloads", True, None, "device"),
    ("DOWNLOAD_WIFI_ONLY", "download_wifi_only", "downloads", False, None, "device"),
    ("DAILY_LIMIT", "daily_limit_enabled", "content", False, None, "profile"),
    ("DAILY_LIMIT_MINUTES", "daily_limit_minutes", "content", "60", ["15", "30", "45", "60", "90", "120", "180", "240"], "profile"),
    ("SCREEN_TIME_REMINDERS", "screen_time_reminders", "content", True, None, "device"),
    ("DEEP_FLOW_ON_SEARCH", "deep_flow_on_search", "content", False, None, "profile"),
    ("DISCOVERY_APPETITE", "discovery_appetite", "content", "balanced", ["focused", "balanced", "exploratory"], "profile"),
    ("LOADING_ANIMATION", "loading_animation", "appearance", "spinner", ["spinner", "sweep", "pulse", "dots"], "device"),
    ("SCROLLING_TEXT", "scrolling_text_enabled", "appearance", True, None, "device"),
    ("HAPTICS", "haptics_enabled", "appearance", True, None, "device"),
    ("TAB_LABELS", "tab_labels_enabled", "appearance", True, None, "device"),
    ("HOME_NAV_TAB_ENABLED", "home_nav_tab_enabled", "appearance", True, None, "device"),
    ("SHORTS_NAV_TAB_ENABLED", "shorts_nav_tab_enabled", "appearance", False, None, "device"),
    ("SUBSCRIPTIONS_NAV_TAB_ENABLED", "subscriptions_nav_tab_enabled", "appearance", True, None, "device"),
    ("LIBRARY_NAV_TAB_ENABLED", "library_nav_tab_enabled", "appearance", True, None, "device"),
    ("HIDE_NAV_ON_SCROLL", "hide_nav_on_scroll", "appearance", True, None, "device"),
    ("CARD_FEEDBACK_BUTTONS", "card_feedback_buttons", "appearance", False, None, "profile"),
    ("PLAYLIST_CARD_COLOR", "playlist_card_color", "appearance", "artwork", ["artwork", "soft", "theme"], "profile"),
    ("THUMBNAIL_SIZE", "thumbnail_size", "appearance", "medium", ["compact", "medium", "large"], "device"),
    ("TRANSLATION_PROVIDER", "translation_provider", "content", "off", ["off", "google", "mymemory", "lingva", "simplytranslate", "libretranslate"], "device"),
    ("TRANSLATION_TARGET_LANGUAGE", "translation_target_language", "content", "app", "*", "device"),
    ("IOS_AUTO_UPDATE_CHECK", "ios_auto_update_check", "data", True, None, "device"),
]


def definition(name, _key, area, default, allowed, _scope):
    if allowed is None:
        return f'  bool(SETTINGS.{name}, "{area}", {str(default).lower()}, "wired"),\n'
    if allowed == "*":
        return f'  str(SETTINGS.{name}, "{area}", "{default}", "wired"),\n'
    values = allowed if isinstance(allowed, str) else json.dumps(allowed)
    return f'  str(SETTINGS.{name}, "{area}", "{default}", "wired", {values}),\n'


SCHEMA = "src/lib/settings/schema.ts"
before(SCHEMA, '  DEFAULT_QUALITY_WIFI: "default_quality_wifi",\n', "".join(f'  {s[0]}: "{s[1]}",\n' for s in SETTINGS))
before(SCHEMA, '  [SETTINGS.DEFAULT_QUALITY_WIFI]: "device",\n', "".join(f'  [SETTINGS.{s[0]}]: "{s[5]}",\n' for s in SETTINGS))
before(
    SCHEMA,
    '  str(SETTINGS.DEFAULT_QUALITY_WIFI, "quality", "1080p", "wired", QUALITY_VALUES),\n',
    "".join(definition(*s) for s in SETTINGS),
)
# The backend keeps its own list of the settings every profile shares, with its length in the type.
KEYS = "src-tauri/src/profiles/device_keys.rs"
with open(KEYS, encoding="utf-8") as f:
    head = re.search(r"pub const SCHEMA_DEVICE_KEYS: \[&str; (\d+)\] = \[\n", f.read())
if not head:
    sys.exit(f"ios-settings: {KEYS}: SCHEMA_DEVICE_KEYS not found")
device = [s[1] for s in SETTINGS if s[5] == "device"]
replace(
    KEYS,
    head.group(0),
    f"pub const SCHEMA_DEVICE_KEYS: [&str; {int(head.group(1)) + len(device)}] = [\n"
    + "".join(f'    "{key}",\n' for key in device),
)

# 3. The rows and cards.
ITEM = "src/components/settings/SettingItem.tsx"
before(ITEM, "import { ChevronRight } from 'lucide-react';\n", "import { createPortal } from 'react-dom';\n")
after(
    ITEM,
    "import { useNewSettingLabels } from '../../lib/settings/useNewSettingLabels';\n",
    "import { useRowSlot } from '../iosSettings/slots';\n",
)
replace(
    ITEM,
    "export function SettingItem({ title,",
    "/** The row where it stands, or in the place an iOS page keeps for it. */\n"
    "export function SettingItem({ rowId, ...props }: SettingItemProps) {\n"
    "  const slot = useRowSlot(rowId);\n"
    "  if (slot === undefined) return <SettingRow {...props} />;\n"
    "  return slot && createPortal(<SettingRow {...props} />, slot);\n"
    "}\n\n"
    "function SettingRow({ title,",
)
replace(
    ITEM,
    "export interface SettingItemProps {\n",
    "export interface SettingItemProps {\n"
    "  /** The key of the title, by which an iOS page finds the row. */\n"
    "  rowId?: StringKey;\n",
)
replace(ITEM, "import { getString } from '../../lib/i18n/index';\n", "import { getString, type StringKey } from '../../lib/i18n/index';\n")

# Every row names the key its title comes from.
ROW_TITLE = re.compile(r"(<SettingItem\b[^<]*?)\btitle=\{getString\(([^(){},]+)\)\}")
named = 0
for source in sorted(
    glob.glob("src/components/settings/**/*.tsx", recursive=True)
    + glob.glob("src/components/scrobbling/*.tsx")
    + glob.glob("src/components/extensions/*.tsx")
    + ["src/pages/ExtensionsPage.tsx"]
):
    with open(source, encoding="utf-8") as f:
        text = f.read()
    text, found = ROW_TITLE.subn(r"\1rowId={\2} title={getString(\2)}", text)
    named += found
    if found:
        with open(source, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
if named < 200:
    sys.exit(f"ios-settings: only {named} settings rows found; upstream writes them another way now")
print(f"named {named} settings rows")

GROUP = "src/components/settings/SettingsGroup.tsx"
after(GROUP, "import type { ReactNode } from 'react';\n", "\nimport { useIsRowSource } from '../iosSettings/slots';\n")
replace(
    GROUP,
    "export function SettingsGroup({ title, anchor, children }: SettingsGroupProps) {\n",
    "export function SettingsGroup({ title, anchor, children }: SettingsGroupProps) {\n"
    "  if (useIsRowSource()) return <>{children}</>;\n",
)
replace(GROUP, "text-sm font-semibold text-primary px-1", "text-[13px] font-semibold text-primary px-3")
replace(GROUP, "[&>*:first-child]:rounded-t-2xl [&>*:last-child]:rounded-b-2xl", "[&>*:first-child]:rounded-t-3xl [&>*:last-child]:rounded-b-3xl")

PAGE = "src/pages/Settings.tsx"
before(
    PAGE,
    "import { PlayerTab } from '../components/settings/tabs/PlayerTab';\n",
    "import { IosSettings } from '../components/iosSettings/IosSettings';\n"
    "import { IS_ADAPTIVE_LAYOUT } from '../lib/adaptive/runtime';\n",
)
replace(
    PAGE,
    "export const Settings: React.FC = () => {\n  return (\n",
    "export const Settings: React.FC = () => {\n  if (IS_ADAPTIVE_LAYOUT) return <IosSettings />;\n  return (\n",
)
# The page scrolls behind a bar of its own, up to the top edge of the screen.
WRAPPER = "src/components/layout/PageWrapper.tsx"
replace(WRAPPER, "              || isSettingsPage\n", "")
replace(
    WRAPPER,
    "                ? isShortsPage\n",
    "                ? isShortsPage || isSettingsPage || location.pathname === '/feed' || location.pathname === '/sponsorblock'\n",
)

with open("src/App.css", "a", encoding="utf-8", newline="\n") as f:
    f.write(
        """
/* Cards of the iOS settings pages. A row sits in a `display: contents` place (iosSettings/slots.tsx),
   so the card styles what is inside those; a card none of whose rows exist right now isn't shown. */
.ios-settings-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: hidden;
  border-radius: 1.5rem;
  --color-surface-container-high: var(--color-surface-row-control);
  --color-surface-container-highest: var(--color-surface-row-control-hover);
}
.ios-settings-card > :not(.contents),
.ios-settings-card > .contents > * {
  border-radius: 4px;
  background-color: var(--color-surface-row-val);
}
/* A wide control goes under the text instead of squeezing it into a column. */
[data-ios-settings] [data-setting-title]:has(> .flex-1) {
  flex-wrap: wrap;
  row-gap: 0.625rem;
}
[data-ios-settings] [data-setting-title] > .flex-1 {
  flex: 1 1 11rem;
}
[data-ios-settings] [data-setting-title] > .shrink-0:not(:first-child, svg) {
  margin-inline-start: auto;
}
.ios-settings-section:not(:has([data-setting-title], [data-setting-content])) {
  display: none;
}

/* Harmonize Your taste (/feed) and Extensions (/sponsorblock) with the iOS Settings card language. */
[data-ios-settings-surface] .surface-panel {
  border-radius: 1.5rem;
  border-color: transparent;
  background-color: var(--color-surface-row-val);
  --color-surface-container-high: var(--color-surface-row-control);
  --color-surface-container-highest: var(--color-surface-row-control-hover);
}
[data-ios-settings-surface] [data-setting-title]:has(> .flex-1) {
  flex-wrap: wrap;
  row-gap: 0.625rem;
}
[data-ios-settings-surface] [data-setting-title] > .flex-1 {
  flex: 1 1 11rem;
}
[data-ios-settings-surface] [data-setting-title] > .shrink-0:not(:first-child, svg) {
  margin-inline-start: auto;
}

/* Loading animation styles chosen in Settings > Appearance > Loading animation. */
@keyframes flow-loading-sweep-spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes flow-loading-sweep-dash {
  0% {
    stroke-dasharray: 12 48;
    stroke-dashoffset: 0;
  }
  50% {
    stroke-dasharray: 34 26;
    stroke-dashoffset: -12;
  }
  100% {
    stroke-dasharray: 12 48;
    stroke-dashoffset: -48;
  }
}
@keyframes flow-loading-pulse {
  0%, 100% {
    transform: scale(0.76);
    opacity: 0.4;
  }
  50% {
    transform: scale(1.1);
    opacity: 1;
  }
}
@keyframes flow-loading-dots {
  0%, 100% {
    background-position: 14% 66%, 50% 66%, 86% 66%;
  }
  25% {
    background-position: 14% 20%, 50% 66%, 86% 66%;
  }
  50% {
    background-position: 14% 66%, 50% 20%, 86% 66%;
  }
  75% {
    background-position: 14% 66%, 50% 66%, 86% 20%;
  }
}

:root[data-loading-style="sweep"] svg.lucide-loader-circle {
  animation: flow-loading-sweep-spin 1.35s linear infinite !important;
}
:root[data-loading-style="sweep"] svg.lucide-loader-circle path {
  stroke-linecap: round;
  animation: flow-loading-sweep-dash 1.35s ease-in-out infinite;
}
:root[data-loading-style="pulse"] svg.lucide-loader-circle {
  animation: flow-loading-pulse 1.15s ease-in-out infinite !important;
}
:root[data-loading-style="dots"] svg.lucide-loader-circle {
  animation: flow-loading-dots 0.95s ease-in-out infinite !important;
  background-image:
    radial-gradient(circle, currentColor 54%, transparent 60%),
    radial-gradient(circle, currentColor 54%, transparent 60%),
    radial-gradient(circle, currentColor 54%, transparent 60%);
  background-repeat: no-repeat;
  background-size: 26% 26%;
}
:root[data-loading-style="dots"] svg.lucide-loader-circle path {
  opacity: 0;
}

/* Marquee scrolling for long titles and names (Appearance > Scrolling text). */
@keyframes flow-marquee-glide {
  0%, 18% {
    transform: translateX(0);
  }
  66%, 84% {
    transform: translateX(var(--flow-marquee-offset, 0px));
  }
  100% {
    transform: translateX(0);
  }
}
.flow-marquee-host {
  -webkit-mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 14px), transparent 100%);
  mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 14px), transparent 100%);
}
.flow-marquee-track {
  animation: flow-marquee-glide var(--flow-marquee-duration, 7s) ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .flow-marquee-track {
    animation: none !important;
    transform: none !important;
  }
  .flow-marquee-host {
    -webkit-mask-image: none;
    mask-image: none;
    text-overflow: ellipsis;
  }
}
"""
    )
print("appended to src/App.css")

# Settings slides in over the page it is opened from, and its pages over each other.
MOTION = "src/lib/usePageEnterMotion.ts"
after(MOTION, 'import { MOTION_EASE, motionMs } from "./motion";\n', 'import { isPagePushRunning } from "./settingsTransition";\n')
after(MOTION, "    shownKey.current = key;\n", "    if (isPagePushRunning()) return;\n")
ROUTER = "src/components/layout/TabRouter.tsx"
after(
    ROUTER,
    'import { isMusicRoute } from "../../lib/musicRoutes";\n',
    'import { stepWithPagePush } from "../../lib/settingsTransition";\n',
)
replace(
    ROUTER,
    "    if (!opensInMainWindow(to)) useTabsStore.getState().push(to, state);\n",
    "    if (opensInMainWindow(to)) return;\n"
    "    const from = currentEntry(activeTab(useTabsStore.getState())).pathname;\n"
    '    stepWithPagePush(from, to, "forward", () => useTabsStore.getState().push(to, state));\n',
)
TABS = "src/store/useTabsStore.ts"
before(TABS, "  goInTab,\n", "  currentEntry,\n")
after(TABS, 'import { create } from "zustand";\n', 'import { stepWithPagePush } from "../lib/settingsTransition";\n')
replace(
    TABS,
    '    if (next) set({ ...updateTab(current, next), action: NavigationType.Pop, cause: "history", lastStep: delta < 0 ? -1 : 1 });\n',
    "    if (!next) return;\n"
    '    stepWithPagePush(currentEntry(activeTab(current)).pathname, currentEntry(next), delta < 0 ? "back" : "forward", () =>\n'
    '      set({ ...updateTab(get(), next), action: NavigationType.Pop, cause: "history", lastStep: delta < 0 ? -1 : 1 }),\n'
    "    );\n",
)

# 4. The controller that keeps the phone in step with the settings.
APP = "src/App.tsx"
after(
    APP,
    'import { WellbeingController } from "./components/settings/WellbeingController";\n',
    'import { IosDeviceController } from "./components/iosSettings/IosDeviceController";\n',
)
after(APP, "          <WellbeingController />\n", "          <IosDeviceController />\n")

REMINDERS = "src/lib/wellbeing/useWellbeingReminders.ts"
after(REMINDERS, 'import { getString, type StringKey } from "../i18n/index";\n', 'import { isNativeGlassEnabled } from "../nativeGlass";\n')
replace(
    REMINDERS,
    'export function useWellbeingReminders() {\n  const breakOn = useAppSettingsStore((s) => s.values[SETTINGS.BREAK_REMINDER] === "true");\n',
    "export function useWellbeingReminders() {\n"
    '  const remindersOn = useAppSettingsStore((s) => s.values[SETTINGS.SCREEN_TIME_REMINDERS] !== "false");\n'
    '  const breakOn = useAppSettingsStore((s) => s.values[SETTINGS.BREAK_REMINDER] === "true") && remindersOn;\n',
)
replace(
    REMINDERS,
    '  const bedtimeOn = useAppSettingsStore((s) => s.values[SETTINGS.BEDTIME_REMINDER] === "true");\n',
    "  // iOS keeps the bedtime reminder itself, so it comes with Flow closed too (IosDeviceController).\n"
    '  const bedtimeOn = useAppSettingsStore((s) => s.values[SETTINGS.BEDTIME_REMINDER] === "true") && !isNativeGlassEnabled();\n',
)

# 5. Quality: the codecs the device decodes, and a start quality that knows mobile data.
HEALTH = "src/lib/codecHealth.ts"
after(HEALTH, 'import { profileStorage } from "./storage/profileStorage";\n', 'import { nativeCodecSupport } from "./nativeCodecs";\n')
after(
    HEALTH,
    "export function deviceSupportsCodec(family: VideoCodecFamily): boolean {\n",
    "  // An iPhone's web view has no `MediaSource` to ask, and AVPlayer plays the video anyway.\n"
    "  const native = nativeCodecSupport();\n"
    "  if (native) return native[family];\n",
)
STREAM = "src/lib/useVideoStream.ts"
replace(
    STREAM,
    'import { filterByPreferredCodec, selectPreferredStreamVariant } from "./settings/playerRuntime";\n',
    'import { filterByPreferredCodec } from "./settings/playerRuntime";\n'
    'import { rememberPickedQuality, selectStartVariant, useStartQuality } from "./qualityPreferences";\n',
)
replace(STREAM, 'import { SETTINGS } from "./settings/schema";\n', "")
replace(STREAM, 'import { useAppSettingsStore } from "../store/useAppSettingsStore";\n', "")
replace(
    STREAM,
    '  const preferredQuality = useAppSettingsStore((s) => s.values[SETTINGS.DEFAULT_QUALITY_WIFI] ?? "1080p");\n'
    '  const preferredCodec = useAppSettingsStore((s) => s.values[SETTINGS.DEFAULT_VIDEO_CODEC] ?? "H.264");\n',
    "  const startQuality = useStartQuality(videoId);\n"
    "  const { quality: preferredQuality, codec: preferredCodec } = startQuality;\n",
)
replace(
    STREAM,
    "selectPreferredStreamVariant(\n          info.variants || [],\n          preferredQuality,\n          preferredCodec,\n          canUseAdaptive,\n        );\n",
    "selectStartVariant(info.variants || [], startQuality, canUseAdaptive);\n",
    2,
)
replace(
    STREAM,
    "      const pickedFor = usePlayerStore.getState().currentVideo?.id;\n",
    "      const pickedFor = usePlayerStore.getState().currentVideo?.id;\n      rememberPickedQuality(pickedFor, variant);\n",
)
SHORT = "src/lib/useShortStream.ts"
replace(SHORT, 'import { SETTINGS } from "./settings/schema";\n', 'import { useShortsStartQuality } from "./qualityPreferences";\n')
replace(SHORT, 'import { useAppSettingsStore } from "../store/useAppSettingsStore";\n', "")
replace(
    SHORT,
    '  const preferredShortsQuality = useAppSettingsStore((s) => s.values[SETTINGS.SHORTS_QUALITY_WIFI] ?? "720p");\n',
    "  const preferredShortsQuality = useShortsStartQuality(videoId);\n",
)
MENU = "src/components/player/PlayerSettingsMenu.tsx"
after(
    MENU,
    'import { qualityTier, variantHeight } from "../../lib/qualityTier";\n',
    'import { nativeCodecSupport } from "../../lib/nativeCodecs";\nimport { codecQualityLabel } from "../../lib/nativeQualityMenu";\n',
)
replace(
    MENU,
    '  return qualities.find((q) => q.id === selectedQualityId)?.qualityLabel || getString("player_menu_quality_auto");\n',
    "  const selected = qualities.find((q) => q.id === selectedQualityId);\n"
    "  if (selected && nativeCodecSupport()) return codecQualityLabel(selected);\n"
    '  return selected?.qualityLabel || getString("player_menu_quality_auto");\n',
)
replace(
    MENU,
    "        activeQualityLabel={activeQualityLabel}\n        isDashPlayback={isDashPlayback}\n        onSelectQuality={onSelectQuality}\n",
    "        onSelectQuality={onSelectQuality}\n",
)

# 6. Downloads: ask first or not, and wait for Wi-Fi.
STORE = "src/store/useDownloadStore.ts"
after(
    STORE,
    'import type { CollectionRequest } from "../lib/useCollectionDownloadSheet";\n',
    "\n"
    "/** Opens the dialog, unless Settings says downloads start without asking. Loaded late: it reads this store. */\n"
    "async function askOrStart(target: Parameters<typeof import(\"../lib/downloadPolicy\").downloadWithoutAsking>[0], ask: () => void) {\n"
    '  const { downloadWithoutAsking } = await import("../lib/downloadPolicy");\n'
    "  if (!downloadWithoutAsking(target)) ask();\n"
    "}\n",
)
replace(
    STORE,
    '  openVideo: (video) => set({ dialog: { kind: "video", video } }),\n'
    '  openMusic: (track) => set({ dialog: { kind: "music", track } }),\n',
    '  openVideo: (video) => void askOrStart({ video }, () => set({ dialog: { kind: "video", video } })),\n'
    '  openMusic: (track) => void askOrStart({ track }, () => set({ dialog: { kind: "music", track } })),\n',
)
replace(
    "src/lib/api/downloads.ts",
    'export function startDownload(request: StartDownloadRequest): Promise<DownloadStarted> {\n'
    '  return invokeBackend<DownloadStarted>("start_download", { request });\n'
    "}\n",
    'export async function startDownload(request: StartDownloadRequest): Promise<DownloadStarted> {\n'
    '  const started = await invokeBackend<DownloadStarted>("start_download", { request });\n'
    '  const { noteDownloadStarted } = await import("../downloadPolicy");\n'
    "  noteDownloadStarted(started.id, request);\n"
    "  return started;\n"
    "}\n",
)

# 7. Video cards: the feed buttons, and the size of list rows.
CARD = "src/components/video/VideoCard.tsx"
after(CARD, "import { VideoHoverPreview } from './VideoHoverPreview';\n", "import { CardFeedback } from './CardFeedback';\n")
before(CARD, "        {/* Three-dot menu button */}\n", "        {adaptiveCard.active && <CardFeedback video={video} />}\n\n")
replace(CARD, 'className="relative aspect-video w-48 shrink-0', 'className="relative aspect-video w-[var(--flow-row-thumb,12rem)] shrink-0')
replace(CARD, "'w-[136px] sm:w-48'", "'w-[var(--flow-row-thumb,8.5rem)] sm:w-48'")

# 8. Diagnostics: hand the report to the share sheet.
DIAGNOSTICS = "src/pages/Diagnostics.tsx"
after(
    DIAGNOSTICS,
    'import { TitleSearchesSection } from "../components/diagnostics/TitleSearchesSection";\n',
    'import { DeviceInfoCard, ShareReportRow } from "../components/iosSettings/DeviceInfoCard";\n',
)
before(DIAGNOSTICS, "      <CrashReportSection />\n", "      <ShareReportRow logs={text} />\n      <DeviceInfoCard />\n\n")

# 9. The settings home has a search bar where the "Continue watching" card sits.
replace(
    "src/components/player/ContinueWatchingMini.tsx",
    'location.pathname.startsWith("/shorts")',
    'location.pathname.startsWith("/shorts") || location.pathname === "/settings"',
)

# 10. An iPhone plays a saved H.264 file everywhere; VP9 in MP4 only some of its players do.
OPTIONS = "src/lib/downloadOptions.ts"
replace(OPTIONS, 'return isMac ? "H.264" : "VP9";', 'return isMac || isNativeGlassEnabled() ? "H.264" : "VP9";')
with open(OPTIONS, encoding="utf-8") as f:
    first_import = next(line for line in f if line.startswith("import "))
before(OPTIONS, first_import, 'import { isNativeGlassEnabled } from "./nativeGlass";\n')

# 11. Discovery appetite: tune FlowNeuro exploration breadth from Settings > Your taste.
DB_CMD = "src-tauri/src/commands/db.rs"
with open(DB_CMD, encoding="utf-8") as f:
    backend_head = re.search(r"pub\(crate\) const BACKEND_SETTINGS: \[&str; (\d+)\] = \[\n", f.read())
if not backend_head:
    sys.exit(f"ios-settings: {DB_CMD}: BACKEND_SETTINGS not found")
replace(
    DB_CMD,
    backend_head.group(0),
    f"pub(crate) const BACKEND_SETTINGS: [&str; {int(backend_head.group(1)) + 1}] = [\n"
    "    crate::ios_discovery::SETTING_KEY,\n",
)
replace(
    DB_CMD,
    "        || crate::titles::content_filter::apply_setting(key, value)\n",
    "        || crate::titles::content_filter::apply_setting(key, value)\n"
    "        || crate::ios_discovery::apply_setting(key, value)\n",
)
RANK = "src-tauri/src/flow_neuro/rank.rs"
replace(
    RANK,
    "        w_novelty: NOVELTY_WEIGHT,\n",
    "        w_novelty: crate::ios_discovery::adjust_novelty_weight(NOVELTY_WEIGHT),\n",
)
replace(
    RANK,
    "        explore_weight: match classify_persona(brain) {\n"
    "            FlowPersona::Explorer => 1.0,\n"
    "            FlowPersona::Specialist => 0.3,\n"
    "            FlowPersona::Initiate => 0.0,\n"
    "            _ => 0.6,\n"
    "        },\n",
    "        explore_weight: crate::ios_discovery::adjust_explore_weight(match classify_persona(brain) {\n"
    "            FlowPersona::Explorer => 1.0,\n"
    "            FlowPersona::Specialist => 0.3,\n"
    "            FlowPersona::Initiate => 0.0,\n"
    "            _ => 0.6,\n"
    "        }),\n",
)
replace(
    RANK,
    "    let jitter_unit = adaptive_jitter(brain.total_interactions, overlap) * median_of(&base);\n",
    "    let jitter_unit = crate::ios_discovery::adjust_jitter(adaptive_jitter(brain.total_interactions, overlap) * median_of(&base));\n",
)
replace(
    RANK,
    "    let extra_exploration = usize::from(brain.consecutive_skips >= BOREDOM_SKIPS);\n",
    "    let extra_exploration = crate::ios_discovery::adjust_extra_exploration(usize::from(brain.consecutive_skips >= BOREDOM_SKIPS));\n",
)
replace(
    "src-tauri/src/services/recommendation_service.rs",
    "        let persona = classify_persona(&brain);\n",
    "        let persona = crate::ios_discovery::adjust_discovery_persona(classify_persona(&brain));\n",
)

# 12. Translation controls on video titles and comments (Settings > Language & region > Translation).
WATCH_META = "src/components/watch/WatchMetadata.tsx"
after(
    WATCH_META,
    'import { toggleWatchLaterWithToast } from "../../lib/watchLaterToggle";\n',
    'import { TitleTranslation } from "../iosSettings/TranslateControls";\n',
)
after(
    WATCH_META,
    '        {showBadge && (\n'
    '          <span title={getString("watch_dearrow_badge_hint")} className="mt-1 shrink-0 text-primary/70">\n'
    '            <WandSparkles size={16} />\n'
    '          </span>\n'
    '        )}\n'
    "        {/* Turning it off here wouldn't reach the pop-out window, which does the recording then. */}\n"
    '        <IncognitoPill surface="video" id={currentVideo.id} canTurnOff={!isPoppedOut} />\n'
    '      </div>\n',
    '      {primaryTitle && <TitleTranslation title={primaryTitle} />}\n',
)
COMMENT = "src/components/watch/CommentItem.tsx"
after(
    COMMENT,
    'import type { CommentImage as CommentImageValue } from "../../types/video";\n',
    'import { CommentTranslation } from "../iosSettings/TranslateControls";\n',
)
after(
    COMMENT,
    '          expanded={textExpanded}\n'
    '          onExpand={onExpandText}\n'
    '        />\n',
    '        {comment.text && <CommentTranslation text={comment.text} reply={reply} />}\n',
)

# 13. Scrolling text (marquee) in the music dock, fullscreen player title and channel labels.
DOCK_INFO = "src/components/music/dock/DockTrackInfo.tsx"
after(
    DOCK_INFO,
    'import type { DockModel } from "./dockModel";\n',
    'import { MarqueeText } from "../../iosSettings/MarqueeText";\n',
)
replace(
    DOCK_INFO,
    '            <span dir="auto" className="line-clamp-1">{shown.title}</span>\n',
    '            <MarqueeText as="div" className="min-w-0 flex-1">{shown.title}</MarqueeText>\n',
)
replace(
    DOCK_INFO,
    '            <div className="mt-0.5 line-clamp-1 text-[13px] font-medium text-chrome-neutral-400">{shown.by}</div>\n',
    '            <MarqueeText as="div" className="mt-0.5 text-[13px] font-medium text-chrome-neutral-400">{shown.by}</MarqueeText>\n',
)
CONTROLS = "src/components/player/FlowPlayerControls.tsx"
after(
    CONTROLS,
    'import { getString } from "../../lib/i18n/index";\n',
    'import { MarqueeText } from "../iosSettings/MarqueeText";\n',
)
replace(
    CONTROLS,
    '            <div dir="auto" className={cx("mb-2 hidden max-w-[70%] truncate text-sm font-bold text-chrome-white/95 sm:block", shade.title && cx("w-fit rounded-full px-3 py-1", shade.title), fade)}>\n'
    '              {title}\n'
    '            </div>\n',
    '            <MarqueeText as="div" className={cx("mb-2 hidden max-w-[70%] text-sm font-bold text-chrome-white/95 sm:block", shade.title && cx("w-fit rounded-full px-3 py-1", shade.title), fade)}>\n'
    '              {title}\n'
    '            </MarqueeText>\n',
)
CARD_META = "src/components/video/CardMeta.tsx"
after(
    CARD_META,
    'import type { Collaborator, VideoSummary } from "../../types/video";\n',
    'import { MarqueeText } from "../iosSettings/MarqueeText";\n',
)
replace(
    CARD_META,
    '      <span dir="auto" className="truncate">{name}</span>\n',
    '      <MarqueeText>{name}</MarqueeText>\n',
)

# 14. About Flow on iOS: show latest Flow-iOS release, automatic update status, and Developer-account OTA / TestFlight actions.
ABOUT = "src/components/settings/tabs/AboutTab.tsx"
after(
    ABOUT,
    "import { PortableGroup } from '../about/PortableGroup';\n",
    "import { IS_ADAPTIVE_LAYOUT } from '../../../lib/adaptive/runtime';\n"
    "import { IosUpdatesCard } from '../../iosSettings/IosUpdatesCard';\n",
)
replace(
    ABOUT,
    "      <SettingsGroup title={getString('settings_group_updates')}>\n",
    "      {IS_ADAPTIVE_LAYOUT ? <IosUpdatesCard /> : (\n"
    "      <SettingsGroup title={getString('settings_group_updates')}>\n",
)
replace(
    ABOUT,
    "      </SettingsGroup>\n\n      <PortableGroup />\n",
    "      </SettingsGroup>\n      )}\n\n      <PortableGroup />\n",
)

# 15. Navigation tab visibility: keep Start Page and Music tab synced with hidden Home/Subscriptions/Library tabs.
CONTENT_TAB = "src/components/settings/tabs/ContentTab.tsx"
after(
    CONTENT_TAB,
    "import { startPageChoices, startPagePath, START_PAGES } from '../../../lib/startPage';\n",
    "import { isLastVisibleBottomTab } from '../../../lib/adaptive/navTabVisibility';\n",
)
replace(
    CONTENT_TAB,
    "  const [musicNav, setMusicNav] = useBoolPref(SETTINGS.MUSIC_NAVIGATION_ENABLED, true);\n"
    "  const [musicContent, setMusicContent] = useBoolPref(SETTINGS.MUSIC_CONTENT_ENABLED, true);\n"
    "  const [categoriesTab, setCategoriesTab] = useBoolPref(SETTINGS.CATEGORIES_NAV_TAB_ENABLED, false);\n"
    "  const [startPage, setStartPage] = usePreference(SETTINGS.DEFAULT_NAV_TAB_INDEX);\n"
    "  const startPageVisibility = { shorts: shortsContent && shortsNav, music: musicContent && musicNav, explore: categoriesTab };\n",
    "  const [homeNav] = useBoolPref(SETTINGS.HOME_NAV_TAB_ENABLED, true);\n"
    "  const [shortsBarNav] = useBoolPref(SETTINGS.SHORTS_NAV_TAB_ENABLED, false);\n"
    "  const [subsNav] = useBoolPref(SETTINGS.SUBSCRIPTIONS_NAV_TAB_ENABLED, true);\n"
    "  const [libraryNav] = useBoolPref(SETTINGS.LIBRARY_NAV_TAB_ENABLED, true);\n"
    "  const [musicNav, setMusicNav] = useBoolPref(SETTINGS.MUSIC_NAVIGATION_ENABLED, true);\n"
    "  const [musicContent, setMusicContent] = useBoolPref(SETTINGS.MUSIC_CONTENT_ENABLED, true);\n"
    "  const [categoriesTab, setCategoriesTab] = useBoolPref(SETTINGS.CATEGORIES_NAV_TAB_ENABLED, false);\n"
    "  const [startPage, setStartPage] = usePreference(SETTINGS.DEFAULT_NAV_TAB_INDEX);\n"
    "  const musicTabLocked = isLastVisibleBottomTab({ home: homeNav, shorts: shortsContent && shortsBarNav, music: musicContent && musicNav, subscriptions: subsNav, library: libraryNav }, 'music');\n"
    "  const startPageVisibility = { home: homeNav, shorts: shortsContent && shortsBarNav, music: musicContent && musicNav, subscriptions: subsNav, library: libraryNav, explore: categoriesTab };\n",
)
replace(
    CONTENT_TAB,
    "<SettingItem rowId={'settings_music_tab'} title={getString('settings_music_tab')} disabled={!musicContent || isSettingDisabledUntilWired(SETTINGS.MUSIC_NAVIGATION_ENABLED)}><ToggleSwitch checked={musicNav} onChange={setMusicNav} disabled={!musicContent || isSettingDisabledUntilWired(SETTINGS.MUSIC_NAVIGATION_ENABLED)} /></SettingItem>",
    "<SettingItem rowId={'settings_music_tab'} title={getString('settings_music_tab')} description={musicTabLocked ? getString('ios_tab_last_required') : undefined} disabled={!musicContent || musicTabLocked || isSettingDisabledUntilWired(SETTINGS.MUSIC_NAVIGATION_ENABLED)}><ToggleSwitch checked={musicNav} onChange={setMusicNav} disabled={!musicContent || musicTabLocked || isSettingDisabledUntilWired(SETTINGS.MUSIC_NAVIGATION_ENABLED)} /></SettingItem>",
)

TAB_SESSION = "src/lib/tabs/useTabSession.ts"
replace(
    TAB_SESSION,
    "  const [page, shortsContent, shortsNav, musicContent, musicNav, explore] = await Promise.all(\n"
    "    [\n"
    "      SETTINGS.DEFAULT_NAV_TAB_INDEX,\n"
    "      SETTINGS.SHORTS_CONTENT_ENABLED,\n"
    "      SETTINGS.SHORTS_NAVIGATION_ENABLED,\n"
    "      SETTINGS.MUSIC_CONTENT_ENABLED,\n"
    "      SETTINGS.MUSIC_NAVIGATION_ENABLED,\n"
    "      SETTINGS.CATEGORIES_NAV_TAB_ENABLED,\n"
    "    ].map((key) => getSetting(key)),\n"
    "  );\n"
    "  return startPagePath(page, {\n"
    "    shorts: shortsContent !== \"false\" && shortsNav !== \"false\",\n"
    "    music: musicContent !== \"false\" && musicNav !== \"false\",\n"
    "    explore: explore !== \"false\",\n"
    "  });\n",
    "  const [page, homeNav, shortsContent, shortsBarNav, musicContent, musicNav, subsNav, libraryNav, explore] = await Promise.all(\n"
    "    [\n"
    "      SETTINGS.DEFAULT_NAV_TAB_INDEX,\n"
    "      SETTINGS.HOME_NAV_TAB_ENABLED,\n"
    "      SETTINGS.SHORTS_CONTENT_ENABLED,\n"
    "      SETTINGS.SHORTS_NAV_TAB_ENABLED,\n"
    "      SETTINGS.MUSIC_CONTENT_ENABLED,\n"
    "      SETTINGS.MUSIC_NAVIGATION_ENABLED,\n"
    "      SETTINGS.SUBSCRIPTIONS_NAV_TAB_ENABLED,\n"
    "      SETTINGS.LIBRARY_NAV_TAB_ENABLED,\n"
    "      SETTINGS.CATEGORIES_NAV_TAB_ENABLED,\n"
    "    ].map((key) => getSetting(key)),\n"
    "  );\n"
    "  return startPagePath(page, {\n"
    "    home: homeNav !== \"false\",\n"
    "    shorts: shortsContent !== \"false\" && shortsBarNav === \"true\",\n"
    "    music: musicContent !== \"false\" && musicNav !== \"false\",\n"
    "    subscriptions: subsNav !== \"false\",\n"
    "    library: libraryNav !== \"false\",\n"
    "    explore: explore !== \"false\",\n"
    "  });\n",
)

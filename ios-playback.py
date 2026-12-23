#!/usr/bin/env python3
"""Playback that lasts, and the LAN, on iOS.

- googlevideo's refusals of what AVPlayer fetches itself reach the visitor and client bookkeeping
  (src-tauri/src/ios_links.rs), and only clients whose streams an iPhone plays are asked.
- The members of a sync group are found through the system's Bonjour (src-tauri/src/ios_bonjour.rs), and
  the LAN service opens anew after the app slept.
- Shorts mute, playback errors and the chapters and transcript fit the phone.

Run from the repository root LAST, after ios-settings.py. Every edit is an exact-text replacement and the
script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-playback: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


# 1. Modules, commands and the Objective-C beside them.
LIB = "src-tauri/src/lib.rs"
replace(
    LIB,
    '#[cfg(target_os = "ios")]\nmod ios_device;\n',
    '#[cfg(target_os = "ios")]\nmod ios_device;\n'
    '#[cfg(target_os = "ios")]\nmod ios_bonjour;\n'
    '#[cfg(any(target_os = "ios", test))]\nmod ios_links;\n',
)
replace(
    LIB,
    "            ios_player::native_player_replace,\n",
    "            ios_player::native_player_replace,\n"
    "            ios_player::native_player_toggle_pip,\n"
    "            ios_links::ios_links_refused,\n"
    "            ios_camera::ios_open_app_settings,\n",
)
replace(
    "src-tauri/build.rs",
    '            .file("ios/FlowDevice.m")\n',
    '            .file("ios/FlowDevice.m")\n'
    '            .file("ios/FlowCamera.m")\n'
    '            .file("ios/FlowPlayback.m")\n'
    '            .file("ios/FlowBonjour.m")\n',
)
# With modules on, the compiler has the app linked against every framework these files import.
replace(
    "src-tauri/build.rs",
    '            .flag("-fobjc-arc")\n            .compile("flow_player_glass");\n',
    '            .flag("-fobjc-arc")\n            .flag("-fmodules")\n            .compile("flow_player_glass");\n',
)

# 2. A refusal only the player saw counts like one the proxy saw.
GATES = "src-tauri/src/api/innertube/core/gate_tracker.rs"
replace(
    GATES,
    "    let Some(client) = query_value(url, \"c\") else {\n"
    "        return;\n"
    "    };\n"
    '    tracing::info!(client = %client, "googlevideo refused a live URL; trying this client last for a while");\n'
    "    gate(&client);\n",
    "    if let Some(client) = query_value(url, \"c\") {\n"
    "        gate_walled(&client);\n"
    "    }\n"
    "}\n"
    "\n"
    "/// Remember that googlevideo refused links of `client`, issued `link_age` ago, which the player fetched\n"
    "/// itself. As with a refused URL, old links say nothing about the client.\n"
    '#[cfg(any(target_os = "ios", test))]\n'
    "pub fn record_refused_client(client: &str, link_age: Duration) {\n"
    "    if link_age <= FRESH_LINK {\n"
    "        gate_walled(client);\n"
    "    }\n"
    "}\n"
    "\n"
    "fn gate_walled(client: &str) {\n"
    '    tracing::info!(client = %client, "googlevideo refused a live URL; trying this client last for a while");\n'
    "    gate(client);\n",
)
replace(
    GATES,
    "    #[test]\n    fn a_new_identity_lifts_every_demotion() {\n",
    "    #[test]\n"
    "    fn a_refusal_only_the_player_saw_counts_while_its_links_are_fresh() {\n"
    "        let _turn = serial();\n"
    "        clear();\n"
    '        record_refused_client("VISIONOS", Duration::from_mins(40));\n'
    '        assert!(!is_gated("VISIONOS"));\n'
    '        record_refused_client("VISIONOS", FRESH);\n'
    '        assert!(is_gated("VISIONOS"));\n'
    "        assert!(take_identity_walled());\n"
    "        clear();\n"
    "    }\n"
    "\n"
    "    #[test]\n    fn a_new_identity_lifts_every_demotion() {\n",
)

# 3. The web clients answer with SABR sessions, which need the `MediaSource` an iPhone lacks.
EXTRACTOR = "src-tauri/src/api/innertube/extractors/player.rs"
replace(
    EXTRACTOR,
    "                let attempt = self\n"
    "                    .try_player_ladder(\n"
    "                        video_id,\n"
    "                        chosen_first(walk_order(PLAYER_CLIENT_LADDER, is_gated), choice, is_gated),\n",
    "                let mut order =\n"
    "                    chosen_first(walk_order(PLAYER_CLIENT_LADDER, is_gated), choice, is_gated);\n"
    '                if cfg!(target_os = "ios") {\n'
    "                    order.retain(|client| !client.is_web_sabr());\n"
    "                }\n"
    "                let attempt = self\n"
    "                    .try_player_ladder(\n"
    "                        video_id,\n"
    "                        order,\n",
)
replace(
    EXTRACTOR,
    "        if direct.client.is_web_sabr() || is_live_response(&direct.response) {\n",
    '        if cfg!(target_os = "ios") || direct.client.is_web_sabr() || is_live_response(&direct.response) {\n',
)

# 4. A phone's share of memory.
replace(
    "src-tauri/src/streaming/proxy.rs",
    "const MAX_TOTAL_CACHE_BYTES: usize = 192 * 1024 * 1024;\n",
    'const MAX_TOTAL_CACHE_BYTES: usize = if cfg!(target_os = "ios") { 32 } else { 192 } * 1024 * 1024;\n',
)

# 5. The LAN service.
LAN = "src-tauri/src/sync2/lan_runtime.rs"
MDNS = "use mdns_sd::{DaemonEvent, Receiver, ResolvedService, ServiceDaemon, ServiceEvent, ServiceInfo};\n"
replace(
    LAN,
    MDNS,
    '#[cfg(not(target_os = "ios"))]\n' + MDNS,
)
replace(
    LAN,
    "use crate::sync::qr::is_local_ip;\n",
    '#[cfg(target_os = "ios")]\n'
    "use crate::ios_bonjour::{\n"
    "    DaemonEvent, Receiver, ResolvedService, ServiceDaemon, ServiceEvent, ServiceInfo, resumed,\n"
    "};\n"
    "use crate::sync::qr::is_local_ip;\n"
    "\n"
    "/// Only a phone puts the app to sleep and closes its sockets.\n"
    '#[cfg(not(target_os = "ios"))]\n'
    "async fn resumed() {\n"
    "    std::future::pending().await\n"
    "}\n",
)
replace(
    LAN,
    "            // Like a network change: every member is due again, once.\n",
    "            () = resumed() => {\n"
    '                tracing::info!(target: "flow::sync2", "back in front; opening the LAN service again");\n'
    "                break;\n"
    "            }\n"
    "            // Like a network change: every member is due again, once.\n",
)
# The icon this device has in the others' "Play on".
HUB = "src-tauri/src/sync2/live_hub.rs"
replace(
    HUB,
    "const PRESENCE: (&[Ability], DeviceKind) = (&[Ability::Play, Ability::Remote], DeviceKind::Desktop);\n",
    "const PRESENCE: (&[Ability], DeviceKind) = (\n"
    "    &[Ability::Play, Ability::Remote],\n"
    '    if cfg!(target_os = "ios") { DeviceKind::Phone } else { DeviceKind::Desktop },\n'
    ");\n",
)

# 6. The player's quality pill names the resolution only; its helper comes with it.
CONTROLS = "src/components/player/FlowPlayerControls.tsx"
replace(
    CONTROLS,
    'import { getString } from "../../lib/i18n/index";\n',
    'import { getString } from "../../lib/i18n/index";\nimport { pickedQualityName } from "../../lib/nativeQualityMenu";\n',
)

# 7. Shorts: one place decides about the sound, and a muted Short is silent.
FEED = "src/components/shorts/ShortsFeed.tsx"
replace(
    FEED,
    'import { listenForShortsKeys } from "../../lib/shortsKeys";\n',
    'import { listenForShortsKeys } from "../../lib/shortsKeys";\nimport { useShortsMute } from "../../lib/shortsMute";\n',
)
replace(FEED, "  const [muted, setMuted] = useState(true);\n", "  const { muted, setMuted, toggle: toggleMute, toggleByKey } = useShortsMute();\n")
replace(
    FEED,
    "  // The first gesture of any kind lifts the muted start, so that same key press isn't also a toggle.\n"
    "  const muteLiftedByRef = useRef<Event | null>(null);\n"
    "  useEffect(() => {\n"
    "    const unmute = (event: Event) => {\n"
    "      muteLiftedByRef.current = event;\n"
    "      setMuted(false);\n"
    "    };\n"
    "    const opts = { once: true, capture: true } as const;\n"
    '    window.addEventListener("pointerdown", unmute, opts);\n'
    '    window.addEventListener("keydown", unmute, opts);\n'
    '    window.addEventListener("wheel", unmute, opts);\n'
    "    return () => {\n"
    '      window.removeEventListener("pointerdown", unmute, opts);\n'
    '      window.removeEventListener("keydown", unmute, opts);\n'
    '      window.removeEventListener("wheel", unmute, opts);\n'
    "    };\n"
    "  }, []);\n\n",
    "",
)
replace(
    FEED,
    "          if (muteLiftedByRef.current !== event) setMuted((value) => !value);\n",
    "          toggleByKey(event);\n",
)
replace(FEED, "    [advanceToNext, scrollToIndex],\n  );\n\n  useEffect(() => {\n    const active", "    [advanceToNext, scrollToIndex, toggleByKey],\n  );\n\n  useEffect(() => {\n    const active")
replace(FEED, "                  onToggleMute={() => setMuted((value) => !value)}\n", "                  onToggleMute={toggleMute}\n")

SURFACE = "src/components/shorts/ShortVideoSurface.tsx"
# An iPhone's web view can go on playing an element that was muted while it played, so the separate sound
# is paused instead, and taken up again where the picture is.
replace(
    SURFACE,
    "        if (audio && hasSeparateAudio) {\n          realignAudio(false);\n          void audio.play().catch(() => {});\n        }\n",
    "        if (audio && hasSeparateAudio && !mutedRef.current) {\n          realignAudio(false);\n          void audio.play().catch(() => {});\n        }\n",
)
replace(
    SURFACE,
    "      audio.muted = muted;\n"
    "      if (!muted && active && !userPausedRef.current) void audio.play().catch(() => {});\n",
    "      audio.muted = muted;\n"
    "      if (muted) {\n"
    "        audio.pause();\n"
    "      } else if (active && !userPausedRef.current) {\n"
    "        if (video && audio.paused) {\n"
    "          lastAudioResyncAtRef.current = performance.now();\n"
    "          audio.currentTime = video.currentTime;\n"
    "        }\n"
    "        void audio.play().catch(() => {});\n"
    "      }\n",
)
replace(
    SURFACE,
    "if (!video.paused && !userPausedRef.current) void audio.play().catch(() => {});\n",
    "if (!video.paused && !userPausedRef.current && !mutedRef.current) void audio.play().catch(() => {});\n",
    2,
)
replace(
    SURFACE,
    "      if (audio && hasSeparateAudio) {\n"
    "        lastAudioResyncAtRef.current = performance.now();\n"
    "        audio.currentTime = video.currentTime;\n"
    "        void audio.play().catch(() => {});\n"
    "      }\n",
    "      if (audio && hasSeparateAudio && !mutedRef.current) {\n"
    "        lastAudioResyncAtRef.current = performance.now();\n"
    "        audio.currentTime = video.currentTime;\n"
    "        void audio.play().catch(() => {});\n"
    "      }\n",
)
# An element whose sound goes through the equalizer is heard at the equalizer's volume.
replace(
    SURFACE,
    "  useVideoEq(videoRef, audioRef, hasSeparateAudio ? audioUrl : null, 1);\n",
    "  useVideoEq(videoRef, audioRef, hasSeparateAudio ? audioUrl : null, muted ? 0 : 1);\n",
)

# 8. Playback errors on a phone.
ERROR = "src/components/ui/PlayerErrorState.tsx"
replace(
    ERROR,
    'import { UpcomingCountdown } from "./UpcomingCountdown";\n',
    'import { UpcomingCountdown } from "./UpcomingCountdown";\n'
    'import { MobilePlayerError } from "./MobilePlayerError";\n'
    'import { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
)
replace(
    ERROR,
    "export function PlayerErrorState({",
    "export const PlayerErrorState = IS_ADAPTIVE_LAYOUT ? MobilePlayerError : DesktopPlayerError;\n\nfunction DesktopPlayerError({",
)

# Under the row with the way out and the settings, over the controls that can't do anything now.
replace(
    "src/components/player/Player.tsx",
    '        <div className="absolute inset-0 z-30 grid place-items-center bg-chrome-black/60 px-6 text-center">\n',
    "        <div\n"
    "          className={\n"
    "            IS_MOBILE_RUNTIME && errorInfo && !isLoading\n"
    '              ? `absolute inset-x-0 bottom-0 z-30 grid place-items-center bg-chrome-black px-4 ${isPipMode ? "pointer-events-none top-0" : "top-12"}`\n'
    '              : "absolute inset-0 z-30 grid place-items-center bg-chrome-black/60 px-6 text-center"\n'
    "          }\n"
    "        >\n",
)

# 9. Chapters and transcript open in the watch page's sheet.
WATCH = "src/pages/Watch.tsx"
replace(
    WATCH,
    'import { WatchSidePanels } from "../components/watch/WatchSidePanels";\n',
    'import { WatchSidePanels } from "../components/watch/WatchSidePanels";\n'
    'import { MobileChaptersSheet } from "../components/watch/MobileChaptersSheet";\n',
)
replace(WATCH, "  const sidePanels = (\n    <WatchSidePanels\n", "  const sidePanels = (\n    <>\n    <WatchSidePanels\n")
replace(
    WATCH,
    "            }\n          : undefined\n      }\n    />\n  );\n",
    "            }\n          : undefined\n      }\n    />\n"
    "    {IS_ADAPTIVE_LAYOUT && !tabsLayout && (\n"
    "      <MobileChaptersSheet\n"
    "        videoId={videoId}\n"
    "        chapters={videoDetails?.chapters ?? []}\n"
    "        autoChapters={videoDetails?.autoChapters ?? false}\n"
    "        videoThumbnail={dearrowData?.thumbnailUrl || currentVideo?.thumbnailUrl || videoDetails?.thumbnailUrl || undefined}\n"
    "      />\n"
    "    )}\n"
    "    </>\n  );\n",
)
PANELS = "src/components/watch/WatchSidePanels.tsx"
replace(
    PANELS,
    'import { getString } from "../../lib/i18n/index";\n',
    'import { getString } from "../../lib/i18n/index";\nimport { IS_ADAPTIVE_LAYOUT } from "../../lib/adaptive/runtime";\n',
)
replace(
    PANELS,
    "      {isChaptersPanelOpen && <div className={SIDEBAR_PANEL}>{chaptersPanel}</div>}\n",
    "      {isChaptersPanelOpen && !IS_ADAPTIVE_LAYOUT && <div className={SIDEBAR_PANEL}>{chaptersPanel}</div>}\n",
)

# 10. A video found by a search is the feed's card on a phone, without the description and the badges.
CARD = "src/components/video/VideoCard.tsx"
replace(
    CARD,
    "  const isSearchRow = variant === 'search';\n",
    "  const adaptiveCard = useAdaptiveCard();\n"
    "  const isPhoneResult = variant === 'search' && adaptiveCard.bleed;\n"
    "  const isSearchRow = variant === 'search' && !isPhoneResult;\n",
)
replace(CARD, "  const showsProgressBar = isHistoryCard || isContinueCard || progressPercent > 0;\n  const adaptiveCard = useAdaptiveCard();\n", "  const showsProgressBar = isHistoryCard || isContinueCard || progressPercent > 0;\n")
replace(
    CARD,
    "          <CardPills video={video} />\n        </div>\n\n        {adaptiveCard.active && <CardFeedback video={video} />}\n",
    "          {!isPhoneResult && <CardPills video={video} />}\n        </div>\n\n        {adaptiveCard.active && !isPhoneResult && <CardFeedback video={video} />}\n",
)
replace(
    "src/lib/live/devices.ts",
    '          kind: "desktop",\n          thisDevice: true,\n',
    '          kind: IS_ADAPTIVE_LAYOUT ? "phone" : "desktop",\n          thisDevice: true,\n',
)
replace(
    "src/lib/live/devices.ts",
    'import type { LinkedDevice } from "../api/linked";\n',
    'import type { LinkedDevice } from "../api/linked";\nimport { IS_ADAPTIVE_LAYOUT } from "../adaptive/runtime";\n',
)

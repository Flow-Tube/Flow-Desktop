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
    "            ios_player::native_player_update_metadata,\n"
    "            ios_player::native_player_set_navigation,\n"
    "            ios_player::native_player_set_loop,\n"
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
# Live messages reach a member in the order they were sent. Each went out in a session of its own, all at
# once, and a member drops a message older than one it has seen: a `pause` overtaken by the `now` right
# after it was lost, and both devices played on.
replace(
    LAN,
    "/// Sends every live envelope this device seals to the members it met on the LAN lately, each\n"
    "/// in a session of its own.\n",
    "/// How long an envelope's session may hold up the next one to the same member: the envelope itself goes\n"
    "/// out first, and the rest of the session can be a long sync.\n"
    "const IN_ORDER_WITHIN: std::time::Duration = std::time::Duration::from_secs(3);\n"
    "\n"
    "/// Sends one member its live envelopes in order, those that gathered meanwhile in one session.\n"
    "async fn deliver_in_order(\n"
    "    app: AppHandle,\n"
    "    local: Local,\n"
    "    port: u16,\n"
    "    did: String,\n"
    "    mut waiting: tokio::sync::mpsc::UnboundedReceiver<Vec<u8>>,\n"
    ") {\n"
    "    let mut envelopes = Vec::new();\n"
    "    while waiting.recv_many(&mut envelopes, 64).await > 0 {\n"
    "        let live = std::mem::take(&mut envelopes);\n"
    "        let Some((address, to)) = addresses(&app).remove(&did) else {\n"
    "            continue;\n"
    "        };\n"
    "        let (app, local, did) = (app.clone(), local.clone(), did.clone());\n"
    "        let session = tokio::spawn(async move {\n"
    "            let dialer = Dialer {\n"
    "                app: &app,\n"
    "                local: &local,\n"
    "                port,\n"
    "            };\n"
    "            if !dialer.meet((&address, to), &live).await {\n"
    "                unreached(&app, &did);\n"
    "                changed(&app);\n"
    "            }\n"
    "        });\n"
    "        let _ = tokio::time::timeout(IN_ORDER_WITHIN, session).await;\n"
    "    }\n"
    "}\n"
    "\n"
    "/// Sends every live envelope this device seals to the members it met on the LAN lately.\n",
)
replace(
    LAN,
    "    let mut outgoing = subscribe(&app);\n    loop {\n",
    "    let mut outgoing = subscribe(&app);\n"
    "    let mut members = BTreeMap::new();\n"
    "    let mut deliveries = JoinSet::new();\n"
    "    loop {\n",
)
replace(
    LAN,
    "        for (did, (address, to)) in addresses(&app) {\n"
    "            if !near.contains(&did) {\n"
    "                continue;\n"
    "            }\n"
    "            let (app, local, envelope) = (app.clone(), local.clone(), envelope.clone());\n"
    "            tokio::spawn(async move {\n"
    "                let dialer = Dialer {\n"
    "                    app: &app,\n"
    "                    local: &local,\n"
    "                    port,\n"
    "                };\n"
    "                if !dialer.meet((&address, to), &[envelope]).await {\n"
    "                    unreached(&app, &did);\n"
    "                }\n"
    "            });\n"
    "        }\n",
    "        for did in addresses(&app).into_keys().filter(|did| near.contains(did)) {\n"
    "            let member = members.entry(did.clone()).or_insert_with(|| {\n"
    "                let (sender, waiting) = tokio::sync::mpsc::unbounded_channel();\n"
    "                deliveries.spawn(deliver_in_order(app.clone(), local.clone(), port, did, waiting));\n"
    "                sender\n"
    "            });\n"
    "            let _ = member.send(envelope.clone());\n"
    "        }\n",
)
replace(
    LAN,
    "    let app = app.clone();\n"
    "    Arc::new(move |envelope| {\n"
    "        let app = app.clone();\n"
    "        tauri::async_runtime::spawn(async move { receive(&app, &envelope).await });\n"
    "    })\n",
    "    let app = app.clone();\n"
    "    let (arrived, mut waiting) = tokio::sync::mpsc::unbounded_channel::<Vec<u8>>();\n"
    "    // One after the other, in the order they came.\n"
    "    tauri::async_runtime::spawn(async move {\n"
    "        while let Some(envelope) = waiting.recv().await {\n"
    "            receive(&app, &envelope).await;\n"
    "        }\n"
    "    });\n"
    "    Arc::new(move |envelope| {\n"
    "        let _ = arrived.send(envelope);\n"
    "    })\n",
)
replace(
    LAN,
    "    let (mut tried, mut network_changed_at) = (BTreeMap::new(), 0);\n",
    "    let (mut tried, mut network_changed_at) = (BTreeMap::new(), now_ms());\n",
)
# The server live socket also drops while an iPhone sleeps: reopen it as soon as the app comes back.
LIVE = "src-tauri/src/sync2/live.rs"
replace(
    LIVE,
    "use crate::sync::error::SyncError;\n",
    '#[cfg(target_os = "ios")]\n'
    "use crate::ios_bonjour::resumed;\n"
    "use crate::sync::error::SyncError;\n"
    "\n"
    '#[cfg(not(target_os = "ios"))]\n'
    "async fn resumed() {\n"
    "    std::future::pending().await\n"
    "}\n",
)
replace(
    LIVE,
    "        loop {\n"
    "            if let Err(error) = listen(&app).await {\n"
    '                tracing::debug!(target: "flow::sync2", kind = error.kind(), "live channel closed");\n'
    "            }\n"
    "            tokio::time::sleep(RECONNECT_AFTER).await;\n"
    "        }\n",
    "        loop {\n"
    "            let reconnect_now = match listen(&app).await {\n"
    "                Ok(now) => now,\n"
    "                Err(error) => {\n"
    '                    tracing::debug!(target: "flow::sync2", kind = error.kind(), "live channel closed");\n'
    "                    false\n"
    "                }\n"
    "            };\n"
    "            if reconnect_now {\n"
    "                continue;\n"
    "            }\n"
    "            set_server_online(&app, None);\n"
    "            tokio::select! {\n"
    "                _ = tokio::time::sleep(RECONNECT_AFTER) => {}\n"
    "                () = resumed() => {}\n"
    "            }\n"
    "        }\n",
)
replace(
    LIVE,
    "    let ended = relay(app, &mut socket, &mut outgoing).await;\n"
    "    set_server_online(app, None);\n"
    "    ended\n",
    "    let ended = relay(app, &mut socket, &mut outgoing).await;\n"
    "    if !matches!(ended, Ok(true)) {\n"
    "        set_server_online(app, None);\n"
    "    }\n"
    "    ended\n",
)
replace(
    LIVE,
    "async fn listen(app: &AppHandle) -> Result<()> {\n"
    "    let pool = state_pool(app);\n"
    "    let Some(record) = load_group(&pool).await? else {\n"
    "        return Ok(());\n"
    "    };\n"
    "    if record.kind != StoreKind::Server || stopped(&pool).await?.is_some() {\n"
    "        return Ok(());\n"
    "    }\n",
    "async fn listen(app: &AppHandle) -> Result<bool> {\n"
    "    let pool = state_pool(app);\n"
    "    let Some(record) = load_group(&pool).await? else {\n"
    "        return Ok(false);\n"
    "    };\n"
    "    if record.kind != StoreKind::Server || stopped(&pool).await?.is_some() {\n"
    "        return Ok(false);\n"
    "    }\n",
)
replace(
    LIVE,
    "async fn relay(\n"
    "    app: &AppHandle,\n"
    "    socket: &mut WebSocketStream<reqwest::Upgraded>,\n"
    "    outgoing: &mut tokio::sync::broadcast::Receiver<Vec<u8>>,\n"
    ") -> Result<()> {\n",
    "async fn relay(\n"
    "    app: &AppHandle,\n"
    "    socket: &mut WebSocketStream<reqwest::Upgraded>,\n"
    "    outgoing: &mut tokio::sync::broadcast::Receiver<Vec<u8>>,\n"
    ") -> Result<bool> {\n",
)
replace(
    LIVE,
    "                None => return Ok(()),\n"
    "            },\n",
    "                None => return Ok(false),\n"
    "            },\n"
    "            () = resumed() => {\n"
    '                tracing::info!(target: "flow::sync2", "back in front; reopening the live channel");\n'
    "                return Ok(true);\n"
    "            }\n",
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
replace(FEED, "  const [activeIndex, setActiveIndex] = useState(0);\n",
    "  const [activeIndex, setActiveIndex] = useState(() => (videoId && initialQueue ? Math.max(0, initialQueue.findIndex((s) => s.id === videoId)) : 0));\n")
replace(FEED, "  const [unavailableIds, setUnavailableIds] = useState<Set<string>>(new Set());\n",
    "  const [unavailableIds, setUnavailableIds] = useState<Set<string>>(new Set());\n"
    "  const [autoSkipHalted, setAutoSkipHalted] = useState(false);\n"
    "  const consecutiveSkipsRef = useRef(0);\n")
replace(FEED, "  const markUnavailable = useCallback((id: string) => {\n    setUnavailableIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));\n  }, []);\n",
    "  const markUnavailable = useCallback((id: string) => {\n    setUnavailableIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));\n  }, []);\n"
    "  const clearUnavailable = useCallback((id: string) => {\n    consecutiveSkipsRef.current = 0;\n    setAutoSkipHalted(false);\n"
    "    setUnavailableIds((prev) => { if (!prev.has(id)) return prev; const next = new Set(prev); next.delete(id); return next; });\n  }, []);\n"
    "  const notePlaybackStarted = useCallback(() => { consecutiveSkipsRef.current = 0; setAutoSkipHalted(false); }, []);\n")
replace(FEED,
    '    syncedRouteVideoIdRef.current = null;\n    setActiveIndex(0);\n    slideRefs.current[0]?.scrollIntoView({ behavior: "instant", block: "start" });\n',
    '    syncedRouteVideoIdRef.current = null;\n'
    '    const targetIndex = videoId && initialQueue ? Math.max(0, initialQueue.findIndex((s) => s.id === videoId)) : 0;\n'
    '    setActiveIndex(targetIndex);\n'
    '    slideRefs.current[targetIndex]?.scrollIntoView({ behavior: "instant", block: "start" });\n'
    '    if (videoId) clearUnavailable(videoId);\n'
    '    else { consecutiveSkipsRef.current = 0; setAutoSkipHalted(false); }\n')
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
replace(FEED,
    "    if (activeIndex >= items.length - 1) {\n      void loadMore();\n      return;\n    }\n"
    "    const timer = window.setTimeout(() => scrollToIndex(activeIndex + 1), 500);\n"
    "    return () => window.clearTimeout(timer);\n  }, [activeIndex, items, unavailableIds, scrollToIndex, loadMore]);\n",
    "    const explicitLink = Boolean(videoId && !initialQueue && active.id === videoId);\n"
    "    if (explicitLink || consecutiveSkipsRef.current >= 2) { setAutoSkipHalted(true); return; }\n"
    "    if (activeIndex >= items.length - 1) { setAutoSkipHalted(true); void loadMore(); return; }\n"
    "    const timer = window.setTimeout(() => { consecutiveSkipsRef.current += 1; scrollToIndex(activeIndex + 1); }, 500);\n"
    "    return () => window.clearTimeout(timer);\n  }, [activeIndex, initialQueue, items, unavailableIds, scrollToIndex, loadMore, videoId]);\n")
replace(FEED, "                  onToggleMute={() => setMuted((value) => !value)}\n", "                  onToggleMute={toggleMute}\n")
replace(FEED, "                  onUnavailable={() => markUnavailable(short.id)}\n",
    "                  autoSkipping={!autoSkipHalted && !(Boolean(videoId && !initialQueue && short.id === videoId))}\n"
    "                  onPlaybackStarted={notePlaybackStarted}\n"
    "                  onClearUnavailable={() => clearUnavailable(short.id)}\n"
    "                  onUnavailable={() => markUnavailable(short.id)}\n")

SURFACE = "src/components/shorts/ShortVideoSurface.tsx"
# Upstream now synchronizes separate video+audio startup and buffers in WKWebView (`startTogether`,
# `holdSound`, `syncSound`). On iOS we still pause the separate `<audio>` element while muted (so
# WKWebView never keeps playing muted audio in the background) and eagerly call `audio.load()`.
replace(
    SURFACE,
    "          if (soundReady && !soundHeld) {\n",
    "          if (soundReady && !soundHeld && !mutedRef.current) {\n",
)
replace(
    SURFACE,
    "      if (sound) syncTimer = window.setInterval(syncSound, 1_000);\n\n      video.load();\n",
    "      if (sound) syncTimer = window.setInterval(syncSound, 1_000);\n\n"
    "      if (audio && hasSeparateAudio && audioUrlRef.current) audio.load();\n"
    "      video.load();\n"
    "      if (PREFERS_HLS && !hasSeparateAudio && !userPausedRef.current) playNow();\n",
)
replace(
    SURFACE,
    "      if (video) video.muted = true;\n"
    "      audio.muted = muted;\n",
    "      if (video) video.muted = true;\n"
    "      audio.muted = muted;\n"
    "      if (muted) {\n"
    "        audio.pause();\n"
    "      } else if (active && !userPausedRef.current && video && !video.paused) {\n"
    "        if (audio.paused) {\n"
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
# An element whose sound goes through the equalizer is heard at the equalizer's volume.
replace(
    SURFACE,
    "  useVideoEq(videoRef, audioRef, hasSeparateAudio ? audioUrl : null, 1);\n",
    "  useVideoEq(videoRef, audioRef, hasSeparateAudio ? audioUrl : null, muted ? 0 : 1);\n",
)
# Native AVPlayer takeover, Lock Screen sync, and Audio-Only resume handoff for Shorts on iOS.
replace(
    SURFACE,
    'import { noteShortEnded, noteShortProgress } from "../../lib/shortViews";\n',
    'import { noteShortEnded, noteShortProgress } from "../../lib/shortViews";\n'
    'import { PREFERS_HLS } from "../../lib/nativeHls";\n'
    'import { closeNativeShort, SHORT_ROOT_ATTR } from "../../lib/nativePlayer";\n'
    'import { isFacadePending, isNativePlayerActive } from "../../lib/nativeVideoFacade";\n'
    'import { consumePendingShortResume, updateActiveShortSession } from "../../lib/iosShortsSession";\n',
)
replace(
    SURFACE,
    "  onRequestAdvance?: () => void;\n"
    "  onError?: () => void;\n",
    "  onRequestAdvance?: () => void;\n"
    "  onPlaybackStarted?: () => void;\n"
    "  onError?: () => void;\n",
)
replace(
    SURFACE,
    "  onRequestAdvance,\n"
    "  onError,\n",
    "  onRequestAdvance,\n"
    "  onPlaybackStarted,\n"
    "  onError,\n",
)
replace(
    SURFACE,
    "  const userPausedRef = useRef(false);\n",
    "  const userPausedRef = useRef(false);\n"
    "  const onPlaybackStartedRef = useRef(onPlaybackStarted);\n"
    "  onPlaybackStartedRef.current = onPlaybackStarted;\n"
    "  const tearingDownRef = useRef(false);\n"
    "  const suppressNextPauseRef = useRef(false);\n",
)
replace(
    SURFACE,
    "    let loopTimer: number | undefined;\n"
    "\n"
    "    const teardown = () => {\n",
    "    let loopTimer: number | undefined;\n"
    "\n"
    "    const teardown = () => {\n"
    "      tearingDownRef.current = true;\n"
    "      suppressNextPauseRef.current = false;\n"
    "      void closeNativeShort(videoId);\n",
)
replace(
    SURFACE,
    "        if (playingAhead) {\n"
    "          playingAhead = false;\n"
    "          start();\n"
    "          return;\n"
    "        }\n",
    "        if (playingAhead) {\n"
    "          suppressNextPauseRef.current = true;\n"
    "          playingAhead = false;\n"
    "          start();\n"
    "          return;\n"
    "        }\n",
)
replace(
    SURFACE,
    "      if (audio) {\n"
    "        audio.pause();\n"
    '        audio.removeAttribute("src");\n'
    "        audio.load();\n"
    "      }\n"
    "    };\n",
    "      if (audio) {\n"
    "        audio.pause();\n"
    '        audio.removeAttribute("src");\n'
    "        audio.load();\n"
    "      }\n"
    "      tearingDownRef.current = false;\n"
    "    };\n",
)
replace(
    SURFACE,
    "    if (video.paused) {\n"
    "      userPausedRef.current = false;\n",
    "    if (video.paused || userPausedRef.current) {\n"
    "      userPausedRef.current = false;\n",
)
replace(
    SURFACE,
    "    const syncProgress = () => {\n"
    "      advanceAfterIntervalRef.current(video.currentTime || 0);\n"
    "      const length = Number.isFinite(video.duration) ? playableLength(video.duration, listedSecondsRef.current) : 0;\n"
    "      if (length > 0) setDuration(length);\n"
    "      noteShortProgress(videoId, (video.currentTime || 0) * 1000, length * 1000);\n"
    "    };\n"
    "\n"
    '    video.addEventListener("timeupdate", syncProgress);\n'
    '    video.addEventListener("durationchange", syncProgress);\n'
    '    video.addEventListener("loadedmetadata", syncProgress);\n'
    "    return () => {\n"
    '      video.removeEventListener("timeupdate", syncProgress);\n'
    '      video.removeEventListener("durationchange", syncProgress);\n'
    '      video.removeEventListener("loadedmetadata", syncProgress);\n'
    "    };\n"
    "  }, [dashUrl, videoUrl, videoId]);\n",
    "    const syncProgress = () => {\n"
    "      advanceAfterIntervalRef.current(video.currentTime || 0);\n"
    "      const length = Number.isFinite(video.duration) ? playableLength(video.duration, listedSecondsRef.current) : 0;\n"
    "      if (length > 0) setDuration(length);\n"
    "      noteShortProgress(videoId, (video.currentTime || 0) * 1000, length * 1000);\n"
    "      if (active) {\n"
    "        if (!video.paused && userPausedRef.current) {\n"
    "          userPausedRef.current = false;\n"
    "          setUserPaused(false);\n"
    "        }\n"
    "        updateActiveShortSession(videoId, {\n"
    "          currentTime: video.currentTime || 0,\n"
    "          ...(length > 0 ? { durationSeconds: length } : {}),\n"
    "          playbackRate: video.playbackRate || playbackRate,\n"
    "          isPlaying: !video.paused,\n"
    "        });\n"
    "      }\n"
    "    };\n"
    "    const applyPendingResume = () => {\n"
    "      if (!active) return;\n"
    "      const handoff = consumePendingShortResume(videoId);\n"
    "      if (!handoff) return;\n"
    "      if (handoff.rate > 0 && handoff.rate !== playbackRate) setPlaybackRate(normalizePlaybackRate(handoff.rate));\n"
    "      if (handoff.time > 0.25) {\n"
    "        try { video.currentTime = handoff.time; } catch {}\n"
    "      }\n"
    "    };\n"
    "    const syncPlayState = (event: Event) => {\n"
    "      if (!active || tearingDownRef.current) return;\n"
    '      if (event.type === "play" || event.type === "playing") {\n'
    "        userPausedRef.current = false;\n"
    "        setUserPaused(false);\n"
    '        if (event.type === "playing") onPlaybackStartedRef.current?.();\n'
    "        updateActiveShortSession(videoId, { isPlaying: true, currentTime: video.currentTime || 0 });\n"
    "        return;\n"
    "      }\n"
    "      if (suppressNextPauseRef.current) {\n"
    "        suppressNextPauseRef.current = false;\n"
    "        return;\n"
    "      }\n"
    "      if (!video.ended && video.paused && video.readyState >= 2) {\n"
    "        userPausedRef.current = true;\n"
    "        setUserPaused(true);\n"
    "        updateActiveShortSession(videoId, { isPlaying: false, currentTime: video.currentTime || 0 });\n"
    "      }\n"
    "    };\n"
    "\n"
    '    video.addEventListener("timeupdate", syncProgress);\n'
    '    video.addEventListener("durationchange", syncProgress);\n'
    '    video.addEventListener("loadedmetadata", syncProgress);\n'
    '    video.addEventListener("loadedmetadata", applyPendingResume);\n'
    '    video.addEventListener("canplay", applyPendingResume);\n'
    '    video.addEventListener("play", syncPlayState);\n'
    '    video.addEventListener("playing", syncPlayState);\n'
    '    video.addEventListener("pause", syncPlayState);\n'
    "    return () => {\n"
    '      video.removeEventListener("timeupdate", syncProgress);\n'
    '      video.removeEventListener("durationchange", syncProgress);\n'
    '      video.removeEventListener("loadedmetadata", syncProgress);\n'
    '      video.removeEventListener("loadedmetadata", applyPendingResume);\n'
    '      video.removeEventListener("canplay", applyPendingResume);\n'
    '      video.removeEventListener("play", syncPlayState);\n'
    '      video.removeEventListener("playing", syncPlayState);\n'
    '      video.removeEventListener("pause", syncPlayState);\n'
    "    };\n"
    "  }, [active, dashUrl, playbackRate, videoUrl, videoId]);\n",
)
replace(
    SURFACE,
    '  return (\n    <div className="relative h-full w-full">\n      <video\n',
    '  return (\n    <div className="relative h-full w-full" {...(active ? { [SHORT_ROOT_ATTR]: videoId } : {})}>\n      <video\n',
)
replace(
    SURFACE,
    "        onError={(e) => {\n"
    "          const v = e.currentTarget;\n"
    "          if (active && v.error && v.currentSrc) onError?.();\n"
    "        }}\n",
    "        onError={(e) => {\n"
    "          const v = e.currentTarget;\n"
    "          if (active && v.error && v.currentSrc && !isNativePlayerActive() && !isFacadePending()) onError?.();\n"
    "        }}\n",
)
replace(
    SURFACE,
    "              {audioTracks.length > 1 && hasSeparateAudio && (\n",
    "              {audioTracks.length > 1 && (hasSeparateAudio || PREFERS_HLS) && (\n",
)
# Retry once on Short playback errors with a forced backend refresh, and pass Retry/playback state.
SHORT_PLAYER_FILE = "src/components/shorts/ShortPlayer.tsx"
replace(
    SHORT_PLAYER_FILE,
    "  onUnavailable: () => void;\n",
    "  autoSkipping?: boolean;\n"
    "  onPlaybackStarted?: () => void;\n"
    "  onClearUnavailable?: () => void;\n"
    "  onUnavailable: () => void;\n",
)
replace(
    SHORT_PLAYER_FILE,
    "  onUnavailable,\n",
    "  autoSkipping = true,\n"
    "  onPlaybackStarted,\n"
    "  onClearUnavailable,\n"
    "  onUnavailable,\n",
)
replace(
    SHORT_PLAYER_FILE,
    "  const [activeRetryToken, setActiveRetryToken] = useState(0);\n"
    "  const [activeRetryAttempted, setActiveRetryAttempted] = useState(false);\n",
    "  const [activeRetryToken, setActiveRetryToken] = useState(0);\n"
    "  const [activeRetryAttempted, setActiveRetryAttempted] = useState(false);\n"
    "  const [surfaceFailed, setSurfaceFailed] = useState(false);\n",
)
replace(
    SHORT_PLAYER_FILE,
    "  useEffect(() => {\n"
    "    setActiveRetryAttempted(false);\n"
    "    setActiveRetryToken(0);\n"
    "  }, [short.id]);\n",
    "  useEffect(() => {\n"
    "    setActiveRetryAttempted(false);\n"
    "    setActiveRetryToken(0);\n"
    "    setSurfaceFailed(false);\n"
    "  }, [short.id]);\n",
)
replace(
    SHORT_PLAYER_FILE,
    "    onUnavailable();\n"
    "  }, [active, activeRetryAttempted, loading, unavailable, onUnavailable]);\n",
    "    onUnavailable();\n"
    "  }, [active, activeRetryAttempted, loading, unavailable, onUnavailable]);\n"
    "  const handleSurfaceError = () => {\n"
    "    if (!activeRetryAttempted) {\n"
    "      setActiveRetryAttempted(true);\n"
    "      setActiveRetryToken((value) => value + 1);\n"
    "      return;\n"
    "    }\n"
    "    setSurfaceFailed(true);\n"
    "    onUnavailable();\n"
    "  };\n"
    "  const handleManualRetry = () => {\n"
    "    setSurfaceFailed(false);\n"
    "    setActiveRetryAttempted(false);\n"
    "    onClearUnavailable?.();\n"
    "    setActiveRetryToken((value) => value + 1);\n"
    "  };\n"
    "  const handlePlaybackStarted = () => {\n"
    "    setSurfaceFailed(false);\n"
    "    onPlaybackStarted?.();\n"
    "  };\n",
)
replace(
    SHORT_PLAYER_FILE,
    "        unavailable={unavailable}\n",
    "        unavailable={unavailable || surfaceFailed}\n"
    "        autoSkipping={autoSkipping}\n"
    "        onRetry={handleManualRetry}\n"
    "        onPlaybackStarted={handlePlaybackStarted}\n",
)
replace(
    SHORT_PLAYER_FILE,
    "        onUnavailable={onUnavailable}\n",
    "        onUnavailable={handleSurfaceError}\n",
)
replace(
    SHORT_PLAYER_FILE,
    "              onError={() => {\n"
    "                console.error(`[shorts] video error ${short.id}`, dashUrl, videoUrl);\n"
    "                onUnavailable();\n"
    "              }}\n",
    "              onPlaybackStarted={handlePlaybackStarted}\n"
    "              onError={() => {\n"
    "                console.error(`[shorts] video error ${short.id}`, dashUrl, videoUrl);\n"
    "                handleSurfaceError();\n"
    "              }}\n",
)
# Enrich bare link-seed placeholder items once the seeded Shorts feed returns real metadata.
replace(
    "src/lib/useShortsFeed.ts",
    "  const seen = new Set(initial.map((item) => item.id));\n"
    "  const fresh = items.filter((item) => !seen.has(item.id));\n"
    "  return [...initial, ...fresh];\n",
    "  const byId = new Map(items.map((item) => [item.id, item]));\n"
    "  const enriched = initial.map((item) => {\n"
    '    const match = byId.get(item.id);\n'
    '    return match && (item.title === "Short" || !item.channelName.trim()) ? { ...item, ...match } : item;\n'
    "  });\n"
    "  const seen = new Set(enriched.map((item) => item.id));\n"
    "  return [...enriched, ...items.filter((item) => !seen.has(item.id))];\n",
)
# Support flow://shorts?v=ID and flow://shorts/ID deep links and prefetch Shorts streams immediately.
replace(
    "src/lib/flowHandoff.ts",
    '  if (action === "now-playing") return { action: "now-playing" };\n',
    '  if (action === "now-playing") return { action: "now-playing" };\n'
    '  if (action === "shorts") {\n'
    '    const shortId = url.searchParams.get("v") ?? url.pathname.replace(/^\\/+/, "").split("/")[0] ?? "";\n'
    "    if (!VIDEO_ID.test(shortId)) return null;\n"
    '    const dest = linkDestination({ kind: "short", videoId: shortId });\n'
    '    return dest?.kind === "page" ? { action: "page", route: dest.route } : null;\n'
    "  }\n",
)
replace(
    "src/lib/useDeepLinkHandoff.ts",
    '      if (handoff.action === "page") {\n        navigate(handoff.route);\n        return;\n      }\n',
    '      if (handoff.action === "page") {\n'
    '        const shortId = handoff.route.match(/^\\/shorts\\/([A-Za-z0-9_-]{11})$/)?.[1];\n'
    "        if (shortId) prefetchStreamInfo(shortId, { plainLinks: true });\n"
    "        navigate(handoff.route);\n"
    "        return;\n"
    "      }\n",
)
# Forward Short quality & audio track picks (including the initial default / preferred language)
# to native AVPlayer on iOS without reloading the `<video>`.
SHORT_STREAM = "src/lib/useShortStream.ts"
replace(
    SHORT_STREAM,
    'import { codecRank } from "./codecPreference";\n',
    'import { codecRank } from "./codecPreference";\n'
    'import { SETTINGS } from "./settings/schema";\n'
    'import { useAppSettingsStore } from "../store/useAppSettingsStore";\n'
    'import { PREFERS_HLS } from "./nativeHls";\n'
    'import { chooseNativeQuality } from "./nativeQuality";\n'
    'import { chooseNativeAudioTrack } from "./nativeAudio";\n'
    'import { selectPreferredAudioTrackId } from "./settings/playerRuntime";\n',
)
replace(SHORT_STREAM, "  const adaptiveVideo = pickAdaptiveVideoVariant(info, qualityIdOrLabel);\n",
    "  if (PREFERS_HLS && info.hlsManifestUrl) {\n"
    "    return { dashUrl: null, videoUrl: info.hlsManifestUrl, audioUrl: null };\n"
    "  }\n"
    "  const adaptiveVideo = pickAdaptiveVideoVariant(info, qualityIdOrLabel);\n")
replace(SHORT_STREAM,
    "function fetchShortStreamInfo(videoId: string): Promise<StreamInfo> {\n"
    "  return resolveStreamInfo(videoId, { timeoutMs: RESOLVE_TIMEOUT_MS, plainLinks: true });\n}\n",
    "function fetchShortStreamInfo(videoId: string, refresh = false): Promise<StreamInfo> {\n"
    "  return resolveStreamInfo(videoId, { timeoutMs: RESOLVE_TIMEOUT_MS, plainLinks: true, refresh });\n}\n")
replace(SHORT_STREAM, "    if (retryTokenRef.current !== retryToken) {\n      retryTokenRef.current = retryToken;\n",
    "    const isRetry = retryTokenRef.current !== retryToken;\n    if (isRetry) {\n      retryTokenRef.current = retryToken;\n")
replace(SHORT_STREAM, "    fetchShortStreamInfo(videoId)\n", "    fetchShortStreamInfo(videoId, isRetry)\n")
replace(
    SHORT_STREAM,
    "  const [dashUrl, setDashUrl] = useState<string | null>(null);\n",
    '  const preferredAudioLanguage = useAppSettingsStore((s) => s.values[SETTINGS.PREFERRED_AUDIO_LANGUAGE] ?? "original");\n'
    "  const preferredAudioLanguageRef = useRef(preferredAudioLanguage);\n"
    "  preferredAudioLanguageRef.current = preferredAudioLanguage;\n"
    "  const [dashUrl, setDashUrl] = useState<string | null>(null);\n",
)
replace(
    SHORT_STREAM,
    "  const applyStreamInfo = useCallback((info: StreamInfo, qualityIdOrLabel: string, audioTrackId?: string | null) => {\n"
    "    streamInfoRef.current = info;\n"
    "    qualityRef.current = qualityIdOrLabel;\n"
    "    setVariants(visibleShortQualities(info.variants || []));\n"
    "    setCaptions(info.captions || []);\n"
    "    setAudioTracks(shortAudioChoices(info));\n"
    "    const source = selectShortPlaybackSource(info, qualityIdOrLabel, audioTrackId);\n",
    "  const applyStreamInfo = useCallback((info: StreamInfo, qualityIdOrLabel: string, audioTrackId?: string | null) => {\n"
    "    streamInfoRef.current = info;\n"
    "    qualityRef.current = qualityIdOrLabel;\n"
    "    setVariants(visibleShortQualities(info.variants || []));\n"
    "    setCaptions(info.captions || []);\n"
    "    const choices = shortAudioChoices(info);\n"
    "    setAudioTracks(choices);\n"
    "    const effectiveAudioId =\n"
    "      audioTrackId ?? selectPreferredAudioTrackId(choices, preferredAudioLanguageRef.current);\n"
    "    if (audioTrackId == null && effectiveAudioId !== selectedAudioRef.current) {\n"
    "      selectedAudioRef.current = effectiveAudioId;\n"
    "      setSelectedAudioTrackId(effectiveAudioId);\n"
    "    }\n"
    "    const effectiveTrack =\n"
    "      (effectiveAudioId ? choices.find((track) => track.id === effectiveAudioId) : undefined) ??\n"
    "      choices.find((track) => track.isDefault) ??\n"
    "      choices[0];\n"
    "    if (choices.length > 1 && effectiveTrack) {\n"
    "      chooseNativeAudioTrack(videoId, {\n"
    "        languageCode: effectiveTrack.languageCode,\n"
    "        label: effectiveTrack.label,\n"
    "      });\n"
    "    }\n"
    "    const source = selectShortPlaybackSource(info, qualityIdOrLabel, effectiveAudioId);\n",
)
replace(
    SHORT_STREAM,
    "    if (qualityIdOrLabel === \"Auto\") {\n"
    "      setSelectedQualityId(\"auto\");\n"
    "    }\n"
    "  }, []);\n",
    "    if (qualityIdOrLabel === \"Auto\") {\n"
    "      setSelectedQualityId(\"auto\");\n"
    "    }\n"
    "  }, [videoId]);\n",
)
replace(
    SHORT_STREAM,
    '  const selectQuality = useCallback((variant: StreamVariant | "auto") => {\n'
    "    const info = streamInfoRef.current;\n"
    "    if (!info) return;\n"
    '    const nextQuality = variant === "auto" ? "Auto" : variant.id;\n'
    '    setSelectedQualityId(variant === "auto" ? "auto" : variant.id);\n'
    "    applyStreamInfo(info, nextQuality, selectedAudioRef.current);\n"
    "  }, [applyStreamInfo]);\n",
    '  const selectQuality = useCallback((variant: StreamVariant | "auto") => {\n'
    "    const info = streamInfoRef.current;\n"
    "    if (!info) return;\n"
    '    chooseNativeQuality(videoId, variant === "auto" ? null : variant);\n'
    '    const nextQuality = variant === "auto" ? "Auto" : variant.id;\n'
    '    setSelectedQualityId(variant === "auto" ? "auto" : variant.id);\n'
    "    if (PREFERS_HLS && info.hlsManifestUrl) return;\n"
    "    applyStreamInfo(info, nextQuality, selectedAudioRef.current);\n"
    "  }, [applyStreamInfo, videoId]);\n",
)
replace(
    SHORT_STREAM,
    "  const selectAudioTrack = useCallback((id: string) => {\n"
    "    const info = streamInfoRef.current;\n"
    "    if (!info) return;\n"
    "    selectedAudioRef.current = id;\n"
    "    setSelectedAudioTrackId(id);\n"
    "    applyStreamInfo(info, qualityRef.current, id);\n"
    "  }, [applyStreamInfo]);\n",
    "  const selectAudioTrack = useCallback((id: string) => {\n"
    "    const info = streamInfoRef.current;\n"
    "    if (!info) return;\n"
    "    const picked = (info.audioTracks || []).find((track) => track.id === id);\n"
    "    if (picked) chooseNativeAudioTrack(videoId, { languageCode: picked.languageCode, label: picked.label });\n"
    "    selectedAudioRef.current = id;\n"
    "    setSelectedAudioTrackId(id);\n"
    "    if (PREFERS_HLS && info.hlsManifestUrl) return;\n"
    "    applyStreamInfo(info, qualityRef.current, id);\n"
    "  }, [applyStreamInfo, videoId]);\n",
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

# The video's thumbnail would show behind that row.
replace(
    "src/components/player/Player.tsx",
    "  const effectivePoster = hasStartedPlayback || resumeTime > 0 || isSourceSwitching ? undefined : poster || undefined;\n",
    "  const effectivePoster =\n"
    "    hasStartedPlayback || resumeTime > 0 || isSourceSwitching || (IS_MOBILE_RUNTIME && errorInfo) ? undefined : poster || undefined;\n",
)

# The place a video opens at is applied once its media loaded, and the native player tells the page of its
# own loaded metadata too, maybe much later. It already starts at the right place (pageStart.ts), so the
# page only seeks its own element.
PLAYER = "src/components/player/Player.tsx"
replace(
    PLAYER,
    "    const pendingResumeTime = Math.max(resumeTime, pendingResumeTimeRef.current);\n",
    "    const opensAt = Math.max(resumeTime, pendingResumeTimeRef.current);\n"
    "    const place = pageStart.pending(mediaIdentity, opensAt);\n"
    "    const pendingResumeTime = place ?? opensAt;\n"
    "    const native = isNativePlayerActive();\n",
)
replace(
    PLAYER,
    "    if (pendingResumeTime > 0 && Math.abs(video.currentTime - pendingResumeTime) > 0.25) {\n",
    # WebKit answers with a place set before the media loaded, but doesn't always go there.
    "    if (!native && pendingResumeTime > 0 && (place !== null || Math.abs(video.currentTime - pendingResumeTime) > 0.25)) {\n",
)
replace(
    PLAYER,
    "    if (pendingResumeTime > 0 || isLive) {\n",
    "    if (!native) pageStart.arrived(mediaIdentity);\n    if (opensAt > 0 || isLive) {\n",
)
replace(
    PLAYER,
    "    setCurrentTime(nextTime);\n  }, [duration, frameHold, isLive, isScrubbing, setCurrentTime, sponsorSkipTarget]);\n",
    "    pageStart.sought(mediaIdentity, currentVideoId ?? null, nextTime);\n"
    "    setCurrentTime(nextTime);\n  }, [currentVideoId, duration, frameHold, isLive, isScrubbing, mediaIdentity, setCurrentTime, sponsorSkipTarget]);\n",
)
replace(
    PLAYER,
    "    resumeTimeRef.current = resumeTime;\n  }, [resumeTime]);\n",
    "    resumeTimeRef.current = resumeTime;\n  }, [resumeTime]);\n"
    "  useEffect(() => setPageSource(mediaIdentity, currentVideoId ?? null, resumeTime), [currentVideoId, mediaIdentity, resumeTime]);\n"
    "  useEffect(() => () => setPageSource(\"\", null, 0), []);\n",
)
replace(
    PLAYER,
    'import { AmbientGlow } from "./AmbientGlow";\n',
    'import { AmbientGlow } from "./AmbientGlow";\n'
    'import { isNativePlayerActive } from "../../lib/nativeVideoFacade";\n'
    'import { pageStart, setPageSource } from "../../lib/pageStart";\n',
)

# "1,9 Mio. Aufrufe" is 1.9 million, not 19.
UTILS = "src/lib/utils.ts"
replace(
    UTILS,
    '    const cleanStr = count.replace(/,/g, "").trim();\n',
    '    const cleanStr = plainCount(count).replace(/,/g, "").trim();\n',
)
with open(UTILS, encoding="utf-8") as f:
    utils = f.read()
with open(UTILS, "w", encoding="utf-8", newline="\n") as f:
    f.write('import { plainCount } from "./countText";\n\n' + utils)

# What scrolls up under the video doesn't come out again behind the status bar.
replace(
    "src/components/watch/WatchLayout.tsx",
    '    <div data-flow-watch-body className="bg-background text-chrome-neutral-100">\n',
    '    <div data-flow-watch-body className="bg-background text-chrome-neutral-100">\n'
    "      {IS_ADAPTIVE_LAYOUT && (\n"
    '        <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top,0px)] bg-background" />\n'
    "      )}\n",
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

# The player's glow spreads behind the page's text, which a phone keeps lower than the desktop does.
replace(
    "src/components/watch/GlobalVideoPlayer.tsx",
    'className={`pointer-events-none fixed z-30 bg-chrome-black ',
    'className={`pointer-events-none fixed ${IS_ADAPTIVE_LAYOUT ? "z-[28]" : "z-30"} bg-chrome-black ',
)

# 11. Play on. A video that is open here already keeps its page and its stream, so nothing would read the
#     place it is handed over at: it is sought there instead.
PLAYERS = "src/lib/live/players.ts"
replace(
    PLAYERS,
    "function startVideo(session: Session, watch: (videoId: string) => void): Promise<void> {\n",
    "function startVideo(session: Session, watch: (videoId: string) => void): Promise<void> {\n"
    "  const open = usePlayerStore.getState();\n"
    "  if (open.currentVideo?.id === session.video && open.playbackStartedVideoId === session.video) {\n"
    "    useMusicPlayerStore.getState().pause();\n"
    "    watch(session.video);\n"
    "    seekToTime(session.pos / 1000);\n"
    '    open.setIsPlaying(session.state === "playing");\n'
    "    return Promise.resolve();\n"
    "  }\n",
)
# With both players paused, a command is for the one that played last, not always for the music.
replace(
    PLAYERS,
    "/** The music player when it has a track and the video player isn't playing; otherwise the video. */\n",
    'let playedLast: "music" | "video" | null = null;\n'
    'useMusicPlayerStore.subscribe((state) => state.isPlaying && (playedLast = "music"));\n'
    'usePlayerStore.subscribe((state) => state.isPlaying && (playedLast = "video"));\n'
    "\n"
    "/** The player that plays, else the one that played last; the music when neither has yet. */\n",
)
replace(
    PLAYERS,
    "  if (music.currentTrack && (music.isPlaying || !video.isPlaying)) {\n",
    '  const videoPausedLast = playedLast === "video" && video.currentVideo !== null;\n'
    "  if (music.currentTrack && (music.isPlaying || (!video.isPlaying && !videoPausedLast))) {\n",
)
# The other device may ask its user first, for longer than the handoff waits. When it plays after all, this
# one still has to stop.
PLAY_ON = "src/store/usePlayOnStore.ts"
replace(
    PLAY_ON,
    "const early = new Map<number, Answer>();\n",
    "const early = new Map<number, Answer>();\n"
    "/** What to do when a request is granted only after its wait ended. */\n"
    "const late = new Map<number, () => void>();\n",
)
replace(
    PLAY_ON,
    'async function handOff(to: string, now: Now & { video: string }, pos: number, state: Now["state"] = "playing"): Promise<void> {\n',
    "async function handOff(\n"
    "  to: string,\n"
    "  now: Now & { video: string },\n"
    "  pos: number,\n"
    '  state: Now["state"] = "playing",\n'
    "  onLate?: () => void,\n"
    "): Promise<void> {\n",
)
replace(
    PLAY_ON,
    '  if (!answer.ok) throw new Error(answer.reason ?? "refused");\n',
    "  if (answer.ok) return;\n"
    '  if (answer.reason === "timeout" && onLate) {\n'
    "    late.clear();\n"
    "    late.set(seq, onLate);\n"
    "  }\n"
    '  throw new Error(answer.reason ?? "refused");\n',
)
replace(
    PLAY_ON,
    "    wait(answer);\n    return;\n  }\n",
    "    wait(answer);\n    return;\n  }\n"
    "  const release = late.get(answer.ref);\n"
    "  if (release) {\n"
    "    late.delete(answer.ref);\n"
    "    if (answer.ok) release();\n"
    "    return;\n"
    "  }\n",
)
replace(
    PLAY_ON,
    "      await handOff(did, { ...now, video: now.video }, now.pos);\n"
    "      pauseHere();\n"
    "      set({ controlling: did });\n",
    "      const { video } = now;\n"
    "      const release = () => {\n"
    "        pauseHere();\n"
    "        set({ controlling: did });\n"
    "      };\n"
    "      await handOff(did, { ...now, video }, now.pos, undefined, () => {\n"
    "        if (playing()?.video === video) release();\n"
    "      });\n"
    "      release();\n",
)
# Counted and handed out in one go, so that two messages sent at once keep the order of their counters.
replace(
    HUB,
    "    let (keys, pool) = keys(app).await?;\n    let seq = next_live_seq(&pool).await?;\n",
    "    static SENDING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());\n"
    "    let (keys, pool) = keys(app).await?;\n"
    "    let _sending = SENDING.lock().await;\n"
    "    let seq = next_live_seq(&pool).await?;\n",
)
# What this device plays is told one after the other as well: "paused at 5:00" and "playing at 5:00" follow
# each other within a moment, and the other devices believe the one that arrives last.
LIVE_NOW = "src/lib/live/useLiveNow.ts"
replace(
    LIVE_NOW,
    "      let sentAtMs = 0;\n",
    "      let sentAtMs = 0;\n"
    "      let telling: Promise<void> = Promise.resolve();\n",
)
replace(
    LIVE_NOW,
    "        publishNow(next).catch(() => undefined);\n",
    "        telling = telling.then(() => publishNow(next)).catch(() => undefined);\n",
)
# The device a session is taken from is asked again until it says it paused, or both would play.
replace(
    PLAY_ON,
    "/** Hands `answer` to its wait, or keeps it for a wait that has not started yet. */\n",
    "/** Resolves once `did` answered the pause sent as `seq`; without an answer it is asked again. */\n"
    "async function confirmPause(did: string, seq: number): Promise<void> {\n"
    "  let asked = seq;\n"
    "  for (let left = PAUSE_ATTEMPTS; left > 0; left -= 1) {\n"
    "    const answer = await waitForAnswer(asked, COMMAND_WITHIN_MS);\n"
    "    const { controlling, reported } = usePlayOnStore.getState();\n"
    "    // Playback may have gone back there meanwhile, or have stopped without its answer arriving.\n"
    '    const plays = reported?.devices[did]?.now?.state === "playing";\n'
    '    if (answer.ok || controlling === did || (answer.reason === "timeout" && !plays)) return;\n'
    '    if (answer.reason !== "timeout" || left === 1) break;\n'
    '    asked = await sendLive({ type: "cmd", to: did, cmd: "pause" });\n'
    "  }\n"
    '  useUiStore.getState().showToast({ variant: "error", message: getString("play_on_control_failed", deviceName(did)) });\n'
    "}\n"
    "\n"
    "/** Hands `answer` to its wait, or keeps it for a wait that has not started yet. */\n",
)
replace(
    PLAY_ON,
    "/** Answers kept for a request whose wait has not started yet; more than this are old. */\n",
    "/** How often a device that doesn't answer is asked to pause. */\n"
    "const PAUSE_ATTEMPTS = 3;\n"
    "/** Answers kept for a request whose wait has not started yet; more than this are old. */\n",
)
replace(
    PLAY_ON,
    '      await sendLive({ type: "cmd", to: from, cmd: "pause" });\n      const session',
    '      const asked = await sendLive({ type: "cmd", to: from, cmd: "pause" });\n'
    "      void confirmPause(from, asked).catch(() => undefined);\n"
    "      const session",
)
replace(
    PLAY_ON,
    '      await sendLive({ type: "cmd", to: from, cmd: "pause" });\n      set({ controlling: did });\n',
    '      const asked = await sendLive({ type: "cmd", to: from, cmd: "pause" });\n'
    "      set({ controlling: did });\n"
    "      void confirmPause(from, asked).catch(() => undefined);\n",
)
# 12. Video equalizer (MediaEqEngine): on iOS, video playback runs through the native AVPlayer
#     outside WKWebView. If `eq_state_json` is synced as enabled from Desktop/Android via Flow Sync,
#     MediaEqEngine creates a WKWebView AudioContext and plays a silent 440 Hz probe <audio> element
#     on every `play` event, which steals iOS's AVAudioSession from the app process and causes
#     AVPlayer to auto-pause after ~1 second repeatedly. Keep MediaEqEngine disabled on iOS just
#     like Linux.
MEDIA_EQ = "src/lib/audio/mediaEqEngine.ts"
replace(
    MEDIA_EQ,
    'import { IS_LINUX_RUNTIME } from "../platform";\n',
    'import { IS_LINUX_RUNTIME, IS_MOBILE_RUNTIME } from "../platform";\n',
)
replace(
    MEDIA_EQ,
    "let unavailable = IS_LINUX_RUNTIME;\n",
    "let unavailable = IS_LINUX_RUNTIME || IS_MOBILE_RUNTIME;\n",
)
replace(
    "src/lib/audio/mediaEqEngine.test.ts",
    '  vi.doMock("../platform", () => ({ IS_LINUX_RUNTIME: linux }));\n',
    '  vi.doMock("../platform", () => ({ IS_LINUX_RUNTIME: linux, IS_MOBILE_RUNTIME: false }));\n',
)
# The remote bar on a phone: above the tab bar, with room for the title, and its line takes a tap.
DOCK = "src/components/playon/RemoteDock.tsx"
replace(
    DOCK,
    'className="fixed bottom-6 left-1/2 z-50 h-[72px] w-[90%] max-w-5xl -translate-x-1/2"',
    'className="fixed bottom-[max(1.5rem,calc(var(--ios-mini-player-height,var(--ios-tabbar-height,0px))+0.75rem))] left-1/2 z-50 h-[72px] w-[min(94%,calc(100vw-24px))] max-w-5xl -translate-x-1/2"',
)
replace(DOCK, '<div className="flex w-1/3 min-w-0 items-center gap-3">', '<div className="flex min-w-0 flex-1 items-center gap-3 sm:w-1/3 sm:flex-none">')
replace(DOCK, 'className="aspect-video h-12 shrink-0 rounded-xl object-cover"', 'className="hidden aspect-video h-12 shrink-0 rounded-xl object-cover sm:block"')
replace(DOCK, '<div className="flex w-1/3 items-center justify-center">', '<div className="flex shrink-0 items-center justify-center sm:w-1/3">')
replace(DOCK, '<div className="flex w-1/3 items-center justify-end">', '<div className="flex shrink-0 items-center justify-end sm:w-1/3">')
PROGRESS = "src/components/playon/RemoteProgress.tsx"
replace(
    PROGRESS,
    'import { positionOf } from "../../lib/live/position";\n',
    'import { positionOf } from "../../lib/live/position";\n'
    'import { getString } from "../../lib/i18n/index";\n'
    'import { usePlayOnStore } from "../../store/usePlayOnStore";\n',
)
replace(
    PROGRESS,
    '    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-container-highest">\n'
    '      <span className="block h-full bg-[var(--color-primary)]" style={{ width: `${fraction * 100}%` }} />\n'
    "    </span>\n",
    "    <button\n"
    '      type="button"\n'
    '      aria-label={getString("play_on_seek")}\n'
    "      onClick={(event) => {\n"
    "        const box = event.currentTarget.getBoundingClientRect();\n"
    "        const pos = Math.round(((event.clientX - box.left) / box.width) * device.now.dur);\n"
    '        if (device.now.dur > 0) void usePlayOnStore.getState().drive(device.did, "seek", { pos });\n'
    "      }}\n"
    '      className="absolute inset-x-0 bottom-0 flex h-3.5 items-end"\n'
    "    >\n"
    '      <span className="h-1 w-full bg-surface-container-highest">\n'
    '        <span className="block h-full bg-[var(--color-primary)]" style={{ width: `${fraction * 100}%` }} />\n'
    "      </span>\n"
    "    </button>\n",
)

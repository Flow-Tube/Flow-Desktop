#!/usr/bin/env python3
"""CarPlay widget backend, Siri AppIntents, audio-only video playback, and unified Now Playing on iOS.

Run from the repository root AFTER ios-playback.py. Every edit is an exact-text replacement and the
script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-carplay: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


# 1. Rust module, Tauri commands, and Objective-C bridge file.
LIB = "src-tauri/src/lib.rs"
replace(
    LIB,
    '#[cfg(any(target_os = "ios", test))]\nmod ios_links;\n',
    '#[cfg(any(target_os = "ios", test))]\nmod ios_links;\n'
    '#[cfg(any(target_os = "ios", test))]\nmod ios_carplay;\n',
)
replace(
    LIB,
    "            ios_camera::ios_open_app_settings,\n",
    "            ios_camera::ios_open_app_settings,\n"
    "            ios_music_clients::ios_music_link_failed,\n"
    "            ios_carplay::ios_carplay_init,\n"
    "            ios_carplay::ios_carplay_is_cold_background,\n"
    "            ios_carplay::ios_carplay_write_snapshot,\n"
    "            ios_carplay::ios_carplay_drain_commands,\n"
    "            ios_carplay::ios_carplay_command_handled,\n"
    "            ios_carplay::ios_carplay_keep_music_awake,\n"
    "            ios_carplay::ios_carplay_request_installed_widgets,\n"
    "            ios_carplay::ios_carplay_resolve_channel_latest,\n"
    "            ios_carplay::ios_carplay_resolve_video_search,\n"
    "            ios_carplay::ios_carplay_audio_only_open,\n"
    "            ios_carplay::ios_carplay_audio_only_play,\n"
    "            ios_carplay::ios_carplay_audio_only_pause,\n"
    "            ios_carplay::ios_carplay_audio_only_seek,\n"
    "            ios_carplay::ios_carplay_audio_only_set_rate,\n"
    "            ios_carplay::ios_carplay_audio_only_set_navigation,\n"
    "            ios_carplay::ios_carplay_audio_only_set_segments,\n"
    "            ios_carplay::ios_carplay_audio_only_set_resume_rewind,\n"
    "            ios_carplay::ios_carplay_audio_only_set_sleep,\n"
    "            ios_carplay::ios_carplay_status,\n"
    "            ios_carplay::ios_carplay_audio_only_close,\n"
    "            ios_carplay::ios_carplay_audio_only_state,\n",
)
replace(
    "src-tauri/build.rs",
    '            .file("ios/FlowBonjour.m")\n',
    '            .file("ios/FlowBonjour.m")\n'
    '            .file("ios/FlowCarPlayBridge.m")\n',
)

# 1b. The subscriptions feed as it was last read, for the "Abos" button and the Videos widget.
replace(
    "src/lib/useSubscriptionFeed.ts",
    "export function useSubscriptionFeed(channels: SubscribedChannel[]) {\n",
    "/** The last finished feed of exactly these channels, however old. */\n"
    "export async function readSubscriptionFeed(channelIds: string[]): Promise<{ videos: VideoSummary[]; cachedAt: number } | null> {\n"
    "  const key = feedKey(channelIds);\n"
    "  const mem = feedCache.get(key);\n"
    "  if (mem) return mem;\n"
    "  const persisted = await loadPersistedFeed();\n"
    "  return persisted?.key === key ? persisted : null;\n"
    "}\n"
    "\n"
    "export function useSubscriptionFeed(channels: SubscribedChannel[]) {\n",
)

# 1c. Nothing else is offered in the place of the audio-only bar while it is shown.
replace(
    "src/lib/live/usePlayingElsewhere.ts",
    'import { usePlayerStore } from "../../store/usePlayerStore";\n',
    'import { usePlayerStore } from "../../store/usePlayerStore";\n'
    'import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";\n',
)
replace(
    "src/lib/live/usePlayingElsewhere.ts",
    "  const idleHere = !musicHere && !videoHere;\n",
    "  const audioOnlyHere = useAudioOnlyVideoStore((state) => state.video !== null);\n"
    "  const idleHere = !musicHere && !videoHere && !audioOnlyHere;\n",
)
replace(
    "src/lib/useContinueWatchingOnLaunch.ts",
    'import { usePlayerStore } from "../store/usePlayerStore";\n',
    'import { usePlayerStore } from "../store/usePlayerStore";\n'
    'import { useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";\n',
)
replace(
    "src/lib/useContinueWatchingOnLaunch.ts",
    "  const playing = somethingPlaying || musicLoaded;\n",
    "  const audioOnly = useAudioOnlyVideoStore((s) => s.video !== null);\n"
    "  const playing = somethingPlaying || musicLoaded || audioOnly;\n",
)

# 1d. "Play next" and "Add to queue" go to what is listened to, and in the car a video opens as sound.
PLAYER = "src/store/usePlayerStore.ts"
replace(
    PLAYER,
    'import { startsVideosPaused } from "../lib/startPaused";\n',
    'import { startsVideosPaused } from "../lib/startPaused";\n'
    'import { audioOnlyQueueFor } from "../lib/iosAudioOnlyQueue";\n'
    'import { opensAsSound } from "../lib/iosCarPlayListening";\n',
)
replace(
    PLAYER,
    "(videoId !== state.currentVideo?.id && startsVideosPaused()));\n",
    "(videoId !== state.currentVideo?.id && (startsVideosPaused() || opensAsSound(videoId))));\n",
)
for is_next in ("false", "true"):
    replace(
        PLAYER,
        f'      remote.command("queue", {{ queue: queueWith(remote, [video.id], {is_next}) }});\n'
        '      return "added";\n'
        "    }\n",
        f'      remote.command("queue", {{ queue: queueWith(remote, [video.id], {is_next}) }});\n'
        '      return "added";\n'
        "    }\n"
        "    const listening = audioOnlyQueueFor(video.id);\n"
        f"    if (listening) return listening.add(video, {is_next});\n",
    )
CARD = "src/components/video/VideoCard.tsx"
replace(
    CARD,
    "import { usePlayerStore } from '../../store/usePlayerStore';\n",
    "import { usePlayerStore } from '../../store/usePlayerStore';\n"
    "import { audioOnlyQueueFor } from '../../lib/iosAudioOnlyQueue';\n",
)
replace(
    CARD,
    "    const isDuplicate = player.currentVideo?.id === video.id\n"
    "      || player.queue.some((item) => item.id === video.id);\n",
    "    const listening = audioOnlyQueueFor(video.id);\n"
    "    const isDuplicate = listening\n"
    "      ? listening.has(video.id)\n"
    "      : player.currentVideo?.id === video.id || player.queue.some((item) => item.id === video.id);\n",
)
replace(
    CARD,
    "    const startsPlayback = !player.currentVideo && player.queue.length === 0;\n",
    "    const startsPlayback = !listening && !player.currentVideo && player.queue.length === 0;\n",
)
replace(
    CARD,
    "      undo: () => {\n        const { queue, removeFromQueue } = usePlayerStore.getState();\n",
    "      undo: () => {\n"
    "        if (listening) return listening.remove(video.id);\n"
    "        const { queue, removeFromQueue } = usePlayerStore.getState();\n",
)

# 1e. A page left while its video is only listened to takes its silent player along, instead of leaving it
# floating beside the audio-only bar.
GLOBAL = "src/components/watch/GlobalVideoPlayer.tsx"
replace(
    GLOBAL,
    'import { usePlayerStore } from "../../store/usePlayerStore";\n',
    'import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";\n'
    'import { usePlayerStore } from "../../store/usePlayerStore";\n',
)
replace(
    GLOBAL,
    '    if (action === "expand") expandVideoPlayer();\n'
    '    else if (action === "enter-pip") enterVideoPip("auto");\n'
    '    else if (action === "dismiss") dismissVideoPlayer();\n',
    "    const listening = useAudioOnlyVideoStore.getState().video !== null;\n"
    '    if (action === "expand") expandVideoPlayer();\n'
    '    else if (action === "enter-pip" && !listening) enterVideoPip("auto");\n'
    '    else if (action !== "none") dismissVideoPlayer();\n',
)
replace(
    GLOBAL,
    "    if (!currentVideo) return;\n"
    '    enterVideoPip("manual");\n'
    "    if (!watchVideoIdFromPath(location.pathname)) return;\n",
    "    if (!currentVideo) return;\n"
    '    if (useAudioOnlyVideoStore.getState().video === null) enterVideoPip("manual");\n'
    "    if (!watchVideoIdFromPath(location.pathname)) return;\n",
)

# 1f. What pauses all playback, the sleep timer for instance, pauses what is only listened to (and Shorts) as well.
PAUSE = "src/lib/pauseOtherPlayback.ts"
replace(
    PAUSE,
    'import { usePlayerStore } from "../store/usePlayerStore";\n',
    'import { useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";\n'
    'import { usePlayerStore } from "../store/usePlayerStore";\n'
    'import { getActiveShortSession } from "./iosShortsSession";\n',
)
replace(
    PAUSE,
    "  if (video.isPlaying) video.setIsPlaying(false);\n",
    "  if (video.isPlaying) video.setIsPlaying(false);\n"
    "  const listening = useAudioOnlyVideoStore.getState();\n"
    "  if (listening.isPlaying) listening.pause();\n"
    "  const activeShort = getActiveShortSession();\n"
    "  if (activeShort?.isPlaying) activeShort.pause();\n",
)

# 1g. Shorts in CarPlay (automatic Audio-Only when CarPlay is connected, background-safe prev/next,
#     Shorts queue forwarding to ShortPlayer / MobileShortPlayer, and ShortCard Audio-Only menu item).
SHORTS_FEED = "src/components/shorts/ShortsFeed.tsx"
replace(
    SHORTS_FEED,
    'import { usePlayerStore } from "../../store/usePlayerStore";\n',
    'import { usePlayerStore } from "../../store/usePlayerStore";\n'
    'import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";\n'
    'import { keepPictureInCar, opensAsSound } from "../../lib/iosCarPlayListening";\n'
    'import { shortItemToAudioTarget } from "../../lib/iosShortsSession";\n',
)
replace(
    SHORTS_FEED,
    "  const scrollToIndex = useCallback((index: number) => {\n"
    "    const clamped = Math.max(0, Math.min(index, feedStateRef.current.itemCount - 1));\n"
    '    slideRefs.current[clamped]?.scrollIntoView({ behavior: "smooth", block: "start" });\n'
    "  }, []);\n"
    "\n"
    "  const advanceToNext = useCallback(() => {\n",
    "  const scrollToIndex = useCallback((index: number) => {\n"
    "    const clamped = Math.max(0, Math.min(index, feedStateRef.current.itemCount - 1));\n"
    "    if (document.hidden) setActiveIndex(clamped);\n"
    '    slideRefs.current[clamped]?.scrollIntoView({ behavior: document.hidden ? "instant" : "smooth", block: "start" });\n'
    "  }, []);\n"
    "\n"
    "  const goToPrevious = useCallback(() => {\n"
    "    const { activeIndex: current } = feedStateRef.current;\n"
    "    if (current > 0) scrollToIndex(current - 1);\n"
    "  }, [scrollToIndex]);\n"
    "\n"
    "  // When CarPlay is connected, Shorts open automatically in Audio-Only mode with the full Shorts queue.\n"
    "  useEffect(() => {\n"
    "    if (!activeShort || !opensAsSound(activeShort.id)) return;\n"
    "    const store = useAudioOnlyVideoStore.getState();\n"
    "    if (store.video?.videoId === activeShort.id) return;\n"
    "    const queueTargets = items.map((item) => shortItemToAudioTarget(item));\n"
    "    void store.playQueueAudioOnly(queueTargets, activeIndex).catch((err) => {\n"
    '      console.warn("[shorts] failed to open Short in CarPlay audio-only mode", err);\n'
    "      keepPictureInCar(activeShort.id);\n"
    "    });\n"
    "  }, [activeIndex, activeShort, items]);\n"
    "\n"
    "  // Keep the visible Short slide in sync when CarPlay or Lock Screen advances the Audio-Only Shorts queue.\n"
    "  const audioOnlyShortId = useAudioOnlyVideoStore((state) => (state.video?.isShort ? state.video.videoId : null));\n"
    "  useEffect(() => {\n"
    "    if (!audioOnlyShortId) return;\n"
    "    const idx = items.findIndex((item) => item.id === audioOnlyShortId);\n"
    "    if (idx >= 0 && idx !== activeIndex) {\n"
    "      setActiveIndex(idx);\n"
    '      slideRefs.current[idx]?.scrollIntoView({ behavior: document.hidden ? "instant" : "smooth", block: "start" });\n'
    "    }\n"
    "  }, [activeIndex, audioOnlyShortId, items]);\n"
    "\n"
    "  const advanceToNext = useCallback(() => {\n",
)
replace(
    SHORTS_FEED,
    "                  onRequestAdvance={advanceToNext}\n",
    "                  onRequestAdvance={advanceToNext}\n"
    "                  onRequestPrevious={goToPrevious}\n"
    '                  canGoNext={activeIndex < items.length - 1 || routeState?.queueEnd !== "stop"}\n'
    "                  canGoPrevious={activeIndex > 0}\n"
    "                  shortsQueue={items}\n"
    "                  activeIndex={index}\n",
)

SHORT_PLAYER = "src/components/shorts/ShortPlayer.tsx"
replace(
    SHORT_PLAYER,
    'import { MobileShortPlayer } from "./MobileShortPlayer";\n',
    'import { MobileShortPlayer } from "./MobileShortPlayer";\n'
    'import { useShortIosSession } from "../../lib/useShortIosSession";\n'
    'import { opensAsSound } from "../../lib/iosCarPlayListening";\n',
)
replace(
    SHORT_PLAYER,
    "  onRequestAdvance: () => void;\n"
    "  onMoreLikeThis: () => void;\n",
    "  onRequestAdvance: () => void;\n"
    "  onRequestPrevious?: () => void;\n"
    "  canGoNext?: boolean;\n"
    "  canGoPrevious?: boolean;\n"
    "  shortsQueue?: ShortItem[];\n"
    "  activeIndex?: number;\n"
    "  onMoreLikeThis: () => void;\n",
)
replace(
    SHORT_PLAYER,
    "  onRequestAdvance,\n"
    "  onMoreLikeThis,\n",
    "  onRequestAdvance,\n"
    "  onRequestPrevious,\n"
    "  canGoNext = true,\n"
    "  canGoPrevious = false,\n"
    "  shortsQueue,\n"
    "  activeIndex,\n"
    "  onMoreLikeThis,\n",
)
replace(
    SHORT_PLAYER,
    "  if (IS_ADAPTIVE_LAYOUT && !wide) {\n",
    "  const isMobileShort = IS_ADAPTIVE_LAYOUT && !wide;\n"
    "  const resolvedTitle =\n"
    '    short.title.trim() && short.title !== "Short" ? short.title : details?.title?.trim() || short.title || getString("shorts_short");\n'
    '  const resolvedChannel = short.channelName.trim() || details?.channelName?.trim() || "";\n'
    "  const { isAudioOnlyHere: wideAudioOnlyHere } = useShortIosSession({\n"
    "    short,\n"
    "    active: active && !isMobileShort,\n"
    "    title: resolvedTitle,\n"
    "    channelName: resolvedChannel,\n"
    "    channelId: short.channelId ?? details?.channelId ?? null,\n"
    "    thumbnailUrl: details?.thumbnailUrl ?? short.thumbnailUrl ?? null,\n"
    "    durationSeconds: details?.durationSeconds ?? null,\n"
    "    playbackMode,\n"
    "    canGoNext,\n"
    "    canGoPrevious,\n"
    "    shortsQueue,\n"
    "    activeIndex,\n"
    "    onRequestAdvance,\n"
    "    onRequestPrevious,\n"
    "  });\n"
    "  const wideSuppressVideo = active && !isMobileShort && (wideAudioOnlyHere || opensAsSound(short.id));\n"
    "\n"
    "  if (isMobileShort) {\n",
)
replace(
    SHORT_PLAYER,
    "        onRequestAdvance={onRequestAdvance}\n"
    "        onMoreLikeThis={onMoreLikeThis}\n",
    "        onRequestAdvance={onRequestAdvance}\n"
    "        onRequestPrevious={onRequestPrevious}\n"
    "        canGoNext={canGoNext}\n"
    "        canGoPrevious={canGoPrevious}\n"
    "        shortsQueue={shortsQueue}\n"
    "        activeIndex={activeIndex}\n"
    "        onMoreLikeThis={onMoreLikeThis}\n",
)
replace(
    SHORT_PLAYER,
    "            <ShortVideoSurface\n"
    "              videoId={short.id}\n"
    "              dashUrl={active ? dashUrl : null}\n"
    "              videoUrl={active ? videoUrl : null}\n"
    "              audioUrl={active ? audioUrl : null}\n",
    "            <ShortVideoSurface\n"
    "              videoId={short.id}\n"
    "              dashUrl={active && !wideSuppressVideo ? dashUrl : null}\n"
    "              videoUrl={active && !wideSuppressVideo ? videoUrl : null}\n"
    "              audioUrl={active && !wideSuppressVideo ? audioUrl : null}\n",
)
replace(
    SHORT_PLAYER,
    "              poster={thumbnail}\n"
    "              active={active}\n",
    "              poster={thumbnail}\n"
    "              active={active && !wideSuppressVideo}\n",
)

SHORT_CARD = "src/components/shorts/ShortCard.tsx"
replace(
    SHORT_CARD,
    "  EyeOff,\n",
    "  EyeOff,\n"
    "  Headphones,\n",
)
replace(
    SHORT_CARD,
    'import { useDownloadStore } from "../../store/useDownloadStore";\n',
    'import { useDownloadStore } from "../../store/useDownloadStore";\n'
    'import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";\n'
    'import { nativePipPlatform } from "../../lib/nativePip";\n'
    'import { shortItemToAudioTarget } from "../../lib/iosShortsSession";\n',
)
replace(
    SHORT_CARD,
    "  const downloadShort = () => {\n"
    "    setMenuAnchor(null);\n"
    "    useDownloadStore.getState().openVideo(video);\n"
    "  };\n",
    "  const downloadShort = () => {\n"
    "    setMenuAnchor(null);\n"
    "    useDownloadStore.getState().openVideo(video);\n"
    "  };\n"
    "\n"
    "  const listenShortAudioOnly = () => {\n"
    "    setMenuAnchor(null);\n"
    "    const list = queue.length > 0 ? queue : [short];\n"
    "    const startIdx = Math.max(0, list.findIndex((item) => item.id === short.id));\n"
    "    const targets = list.map((item) =>\n"
    "      item.id === short.id ? shortItemToAudioTarget(item, { title }) : shortItemToAudioTarget(item),\n"
    "    );\n"
    "    void useAudioOnlyVideoStore.getState().playQueueAudioOnly(targets, startIdx).catch((err) => {\n"
    '      console.warn("Failed to listen to Short audio-only", err);\n'
    '      showToast({ variant: "error", message: getString("ios_widget_failed") });\n'
    "    });\n"
    "  };\n",
)
replace(
    SHORT_CARD,
    '            {\n'
    '              id: "download",\n',
    "            ...(nativePipPlatform()\n"
    "              ? [{\n"
    '                id: "listen",\n'
    '                label: getString("ios_audio_only_listen"),\n'
    '                tileLabel: getString("ios_audio_only"),\n'
    "                icon: <Headphones size={18} />,\n"
    '                group: "quick" as const,\n'
    "                onSelect: listenShortAudioOnly,\n"
    "              }]\n"
    "              : []),\n"
    '            {\n'
    '              id: "download",\n',
)

# 2. Mount the CarPlay / Siri / Widget backend controller in the main window.
APP = "src/App.tsx"
replace(
    APP,
    'import { IosDeviceController } from "./components/iosSettings/IosDeviceController";\n',
    'import { IosDeviceController } from "./components/iosSettings/IosDeviceController";\n'
    'import { IosCarPlayController } from "./lib/iosCarPlayBridge";\n'
    'import { AudioOnlyBar } from "./components/player/AudioOnlyBar";\n',
)
replace(
    APP,
    "          <IosDeviceController />\n",
    "          <IosDeviceController />\n"
    "          <IosCarPlayController />\n"
    "          <AudioOnlyBar />\n",
)

print("ios-carplay: done")

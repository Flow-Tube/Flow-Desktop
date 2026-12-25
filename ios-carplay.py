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
    "            ios_carplay::ios_carplay_write_snapshot,\n"
    "            ios_carplay::ios_carplay_drain_commands,\n"
    "            ios_carplay::ios_carplay_command_handled,\n"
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

# 1f. What pauses all playback, the sleep timer for instance, pauses what is only listened to as well.
PAUSE = "src/lib/pauseOtherPlayback.ts"
replace(
    PAUSE,
    'import { usePlayerStore } from "../store/usePlayerStore";\n',
    'import { useAudioOnlyVideoStore } from "../store/useAudioOnlyVideoStore";\n'
    'import { usePlayerStore } from "../store/usePlayerStore";\n',
)
replace(
    PAUSE,
    "  if (video.isPlaying) video.setIsPlaying(false);\n",
    "  if (video.isPlaying) video.setIsPlaying(false);\n"
    "  const listening = useAudioOnlyVideoStore.getState();\n"
    "  if (listening.isPlaying) listening.pause();\n",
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

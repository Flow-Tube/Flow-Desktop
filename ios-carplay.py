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

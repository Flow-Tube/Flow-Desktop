#!/usr/bin/env python3
"""Plays videos on iOS from an HLS playlist.

Without `MediaSource` (an iPhone has only `ManagedMediaSource`) the player fell back to a video-only
file plus a separate `<audio>`, which started slowly, stalled after seeks (a SponsorBlock skip is
one) and stuttered its sound. YouTube's HLS playlist plays well there, so the player takes it first;
for a video without one, src-tauri/src/ios_hls.rs builds one over its H.264 and AAC streams. hls.js plays either, the `<video>` itself where hls.js cannot
(src/lib/nativeHls.ts). Songs get the fast start macOS already gives them.

Run from the repository root, after ios-port.py and ios-immersive.py. Every edit is an exact-text
replacement and the script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-player-hls: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


# Rust: build the playlist whenever a video's streams are resolved.
replace(
    "src-tauri/src/lib.rs",
    '#[cfg(target_os = "ios")]\nmod ios_player;\n',
    '#[cfg(target_os = "ios")]\nmod ios_player;\n#[cfg(target_os = "ios")]\nmod ios_hls;\n',
)
replace(
    "src-tauri/src/commands/youtube.rs",
    "    // Rewrite to clean expires_at for frontend consumption\n",
    '    #[cfg(target_os = "ios")]\n'
    "    crate::ios_hls::attach_master(&mut stream_info, &streaming_manager).await;\n\n"
    "    // Rewrite to clean expires_at for frontend consumption\n",
)
# iOS's WebKit reads a fragmented AAC file to its end before playing, as macOS's does.
replace(
    "src-tauri/src/streaming/hls.rs",
    'pub const SERVE_AAC_AS_HLS: bool = cfg!(target_os = "macos");\n',
    'pub const SERVE_AAC_AS_HLS: bool = cfg!(any(target_os = "macos", target_os = "ios"));\n',
)

# Frontend: try HLS before the direct files on iOS.
STREAM = "src/lib/useVideoStream.ts"
replace(
    STREAM,
    'import { IS_LINUX_RUNTIME } from "./platform";\n',
    'import { IS_LINUX_RUNTIME } from "./platform";\nimport { PREFERS_HLS } from "./nativeHls";\n',
)
# The quality menu picks a direct file, which an HLS playlist has no use for; the native player is held
# to the picked height instead (src/lib/nativeQuality.ts).
replace(
    STREAM,
    'import { PREFERS_HLS } from "./nativeHls";\n',
    'import { PREFERS_HLS } from "./nativeHls";\nimport { chooseNativeQuality } from "./nativeQuality";\n',
)
replace(
    STREAM,
    '  const onSelectQuality = useCallback(\n    (variant: StreamVariant | "auto") => {\n      if (variant === "auto") {\n',
    '  const onSelectQuality = useCallback(\n    (variant: StreamVariant | "auto") => {\n'
    "      const pickedFor = usePlayerStore.getState().currentVideo?.id;\n"
    '      if (pickedFor) chooseNativeQuality(pickedFor, variant === "auto" ? null : variant.height ?? null);\n'
    "      // Switching to a direct file restarted the source and stopped an HLS video; the pick only\n"
    "      // labels the menu and holds the native player to it.\n"
    "      if (hlsManifestUrl) {\n"
    '        setSelectedQualityId(variant === "auto" ? "auto" : variant.id);\n'
    "        return;\n"
    "      }\n"
    '      if (variant === "auto") {\n',
)
replace(
    STREAM,
    "    [audioTracks, dashManifestUrl, preferredCodec, setIsPlaying, streamVariants, handResumeToSource],\n",
    "    [audioTracks, dashManifestUrl, hlsManifestUrl, preferredCodec, setIsPlaying, streamVariants, handResumeToSource],\n",
)
replace(
    STREAM,
    '  if (isLinux && info.hlsManifestUrl && !modes.includes("hls")) modes.push("hls");\n',
    '  if ((isLinux || PREFERS_HLS) && info.hlsManifestUrl && !modes.includes("hls")) modes.push("hls");\n',
)

PLAYER = "src/components/player/Player.tsx"
replace(
    PLAYER,
    'import Hls from "hls.js";\n',
    'import Hls from "hls.js";\nimport { PREFERS_HLS } from "../../lib/nativeHls";\nimport { chooseNativeAudioTrack } from "../../lib/nativeAudio";\n',
)
replace(
    PLAYER,
    "  useEffect(() => {\n"
    "    if (!isDashPlayback) return;\n"
    "    applyDashAudioSelection();\n"
    "  }, [applyDashAudioSelection, isDashPlayback, selectedAudioTrackId]);\n",
    "  useEffect(() => {\n"
    "    if (!isDashPlayback) return;\n"
    "    applyDashAudioSelection();\n"
    "  }, [applyDashAudioSelection, isDashPlayback, selectedAudioTrackId]);\n"
    "\n"
    "  useEffect(() => {\n"
    "    if (!currentVideoId || !selectedAudioTrack) return;\n"
    "    chooseNativeAudioTrack(currentVideoId, {\n"
    "      languageCode: selectedAudioTrack.languageCode,\n"
    "      label: selectedAudioTrack.label,\n"
    "    });\n"
    "    const hls = hlsPlayerRef.current;\n"
    "    if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 1) {\n"
    "      const wantLang = (selectedAudioTrack.languageCode || \"\").toLowerCase();\n"
    "      const wantLabel = (selectedAudioTrack.label || \"\").toLowerCase();\n"
    "      const idx = hls.audioTracks.findIndex(\n"
    "        (t) =>\n"
    "          (wantLabel && (t.name || \"\").toLowerCase() === wantLabel) ||\n"
    "          (wantLang && (t.lang || \"\").toLowerCase() === wantLang),\n"
    "      );\n"
    "      if (idx >= 0 && hls.audioTrack !== idx) hls.audioTrack = idx;\n"
    "    }\n"
    "  }, [currentVideoId, selectedAudioTrack, isHlsPlayback]);\n",
)
replace(
    PLAYER,
    "    if (!Hls.isSupported()) {\n"
    '      logPlayerEventRef.current("hls-mse-unsupported", { hlsManifestUrl });\n',
    "    if (!Hls.isSupported() && PREFERS_HLS) {\n"
    "      video.src = hlsManifestUrl;\n"
    "      return () => {\n"
    '        video.removeAttribute("src");\n'
    "        video.load();\n"
    "      };\n"
    "    }\n"
    "\n"
    "    if (!Hls.isSupported()) {\n"
    '      logPlayerEventRef.current("hls-mse-unsupported", { hlsManifestUrl });\n',
)
# `setPlaybackDesired` omitted `isHlsPlayback` from its dependency array, leaving a stale closure
# where `isHlsPlayback === false` and `src === ""` on HLS videos: tapping Play hit the `else`
# branch and called `video.pause()`, stopping playback while flipping the icon to Pause.
replace(
    PLAYER,
    "  }, [error, isDashPlayback, setIsPlaying, src, usesExternalAudio]);\n",
    "  }, [error, isDashPlayback, isHlsPlayback, setIsPlaying, src, usesExternalAudio]);\n",
)

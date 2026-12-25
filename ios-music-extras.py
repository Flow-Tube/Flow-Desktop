#!/usr/bin/env python3
"""Music features Flow for Android has and Flow Desktop does not: two more styles of sung lyrics, the sung
line above the title, a pause between songs, fades on pause and resume, similar songs in endless radio and
music videos as moving covers.

Run from the repository root AFTER ios-settings.py and ios-liquid-glass.py. Every edit is an exact-text
replacement and the script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-music-extras: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


def after(path, marker, added):
    replace(path, marker, marker + added)


# 1. Lyrics in the manner of Apple Music and of Braccato (src/lib/lyrics/display/styledMotion.ts).
LOOK = "src/lib/lyrics/useLyricsLook.ts"
replace(LOOK, 'export type LyricsAnimation = "cadence" | "classic" | "calm";\n', 'export type LyricsAnimation = "cadence" | "apple_music" | "braccato" | "classic" | "calm";\n')
replace(
    LOOK,
    'const ANIMATIONS: readonly LyricsAnimation[] = ["cadence", "classic", "calm"];\n',
    'const ANIMATIONS: readonly LyricsAnimation[] = ["cadence", "apple_music", "braccato", "classic", "calm"];\n',
)
replace(
    "src/lib/settings/schema.ts",
    '"cadence", "wired", ["cadence", "classic", "calm"]),\n',
    '"cadence", "wired", ["cadence", "apple_music", "braccato", "classic", "calm"]),\n',
)
SURFACE = "src/lib/lyrics/display/karaokeSurface.ts"
replace(SURFACE, "import { CADENCE_EXIT_MS, CADENCE_PEAK_EM, drawCadence,", "import { CADENCE_PEAK_EM, drawCadence,")
after(SURFACE, 'import { cssBlurOf } from "./rowMotion";\n', 'import { drawStyled, drawsLetters, lineExitMs } from "./styledMotion";\n')
replace(SURFACE, 'options.motion && options.animation === "cadence";\n', "options.motion && drawsLetters(options.animation);\n")
replace(SURFACE, "if (this.exitMs >= CADENCE_EXIT_MS)", "if (this.exitMs >= lineExitMs(this.options.animation))")
replace(SURFACE, "this.exitMs / CADENCE_EXIT_MS : 1;", "this.exitMs / lineExitMs(this.options.animation) : 1;")
replace(
    SURFACE,
    "      drawCadence(ctx, this.options.geometry, this.sungPaint, frame);\n",
    '      if (this.options.animation === "cadence") drawCadence(ctx, this.options.geometry, this.sungPaint, frame);\n'
    "      else drawStyled(ctx, this.options.geometry, this.sungPaint, frame, this.options.animation, this.options.textSize);\n",
)
PANEL = "src/components/music/lyrics/LyricsPanel.tsx"
replace(PANEL, 'animation === "cadence" && motionEnabled', "drawsLetters(animation) && motionEnabled")
replace(PANEL, 'import type { LyricsAnimation', 'import { drawsLetters } from "../../../lib/lyrics/display/styledMotion";\nimport type { LyricsAnimation')
LINE = "src/components/music/dock/MiniLyricsLine.tsx"
replace(LINE, 'look.animation === "cadence"', "drawsLetters(look.animation)")
after(LINE, 'import { layoutText } from "../../../lib/lyrics/display/textLayout";\n', 'import { drawsLetters } from "../../../lib/lyrics/display/styledMotion";\n')

# 2. The sung line above the title, and the music video on the cover.
FULL = "src/components/music/sheet/MobileFullLayer.tsx"
after(
    FULL,
    'import { artistsText } from "../../../lib/musicFormat";\n',
    'import { useAnimatedArtwork } from "../../../lib/useAnimatedArtwork";\n'
    'import { useMusicVideoClip } from "../../../lib/useMusicVideoClip";\n'
    'import { MusicVideoLoop } from "../player/MusicVideoLoop";\n'
    'import { PlayerLyricLine } from "../player/PlayerLyricLine";\n',
)
after(
    FULL,
    "  const [hideArtwork] = useBoolPref(SETTINGS.MUSIC_HIDE_ARTWORK);\n  return (\n"[: -len("  return (\n")],
    "  // An album's own motion artwork goes first.\n"
    "  const { loopUrl } = useAnimatedArtwork(track);\n"
    "  const clip = useMusicVideoClip(track, !hideArtwork && !artworkHidden && !loopUrl);\n",
)
replace(
    FULL,
    "            {!artworkHidden && <AnimatedArtworkLoop track={track} />}\n          </>\n",
    "            {!artworkHidden && <AnimatedArtworkLoop track={track} />}\n"
    "            {clip && <MusicVideoLoop key={clip} url={clip} />}\n"
    "          </>\n",
)
replace(
    FULL,
    '          <MarqueeText as="h1" className="text-[22px]',
    "          <PlayerLyricLine track={track} />\n"
    '          <MarqueeText as="h1" className="text-[22px]',
)

# 3. Fades on pause and resume, and the pause between songs.
ENGINE = "src/lib/audio/musicAudioEngine.ts"
after(ENGINE, "  private crossfadeEnabled = false;\n", "  private fadesOnPause = false;\n")
replace(ENGINE, "    return this.eqEngaged || this.crossfadeEnabled;\n", "    return this.eqEngaged || this.crossfadeEnabled || this.fadesOnPause;\n")
replace(
    ENGINE,
    "  /** Back to full volume after a fade-out stopped or was cancelled. */\n",
    "  setFadesOnPause(on: boolean): void {\n"
    "    this.fadesOnPause = on;\n"
    "    this.engageWhilePlaying();\n"
    "  }\n"
    "\n"
    "  /** Whether the volume can glide: an element's own volume can't be set on iOS, the graph's can. */\n"
    "  canFade(): boolean {\n"
    "    return this.graphReady && !!this.active.el && !this.active.el.paused;\n"
    "  }\n"
    "\n"
    "  /** Plays, rising from silence to full volume once the music runs. */\n"
    "  async playFadingIn(seconds: number): Promise<void> {\n"
    "    if (this.needsGraph()) this.ensureGraph();\n"
    "    const gain = this.graphReady ? this.volGain?.gain : undefined;\n"
    "    if (!this.ctx || !gain) return this.play();\n"
    "    this.fadeLevel = 1;\n"
    "    gain.cancelScheduledValues(this.ctx.currentTime);\n"
    "    gain.setValueAtTime(0, this.ctx.currentTime);\n"
    "    await this.play();\n"
    "    const start = this.ctx.currentTime;\n"
    "    gain.cancelScheduledValues(start);\n"
    "    gain.setValueAtTime(0, start);\n"
    "    gain.linearRampToValueAtTime(this.muted ? 0 : volumeGain(this.volume), start + seconds);\n"
    "  }\n"
    "\n"
    "  /** Back to full volume after a fade-out stopped or was cancelled. */\n",
)
MUSIC = "src/store/useMusicPlayerStore.ts"
after(
    MUSIC,
    'import { radioSession } from "../lib/musicRadioSession";\n',
    'import { pauseMusic, playMusic } from "../lib/audio/pauseFade";\n'
    'import { afterSongGap, cancelSongGap, pauseSongGap, resumeSongGap } from "../lib/audio/songGap";\n',
)
replace(
    MUSIC,
    "    userPaused = false;\n    void musicAudioEngine.play();\n    set({ isPlaying: true });\n",
    "    userPaused = false;\n    if (!resumeSongGap()) playMusic();\n    set({ isPlaying: true });\n",
)
replace(
    MUSIC,
    "    stopStallWatch();\n    musicAudioEngine.pause();\n    set({ isPlaying: false });\n  },\n",
    "    stopStallWatch();\n    if (!pauseSongGap()) pauseMusic();\n    set({ isPlaying: false });\n  },\n",
)
replace(MUSIC, "      return;\n    }\n    get().next();\n  },\n", "      return;\n    }\n    afterSongGap(() => get().next());\n  },\n")
replace(MUSIC, "  dismiss: () => {\n", "  dismiss: () => {\n    cancelSongGap();\n")
with open(MUSIC, encoding="utf-8") as f:
    if "  _loadIndex: async (index, " not in f.read():
        sys.exit(f"ios-music-extras: {MUSIC}: _loadIndex not found")
with open(MUSIC, encoding="utf-8") as f:
    text = f.read()
head = text.index("  _loadIndex: async (index, ")
body = text.index("{\n", text.index("=>", head)) + 2
with open(MUSIC, "w", encoding="utf-8", newline="\n") as f:
    f.write(text[:body] + "    // Another song was picked during the pause between two.\n    cancelSongGap();\n" + text[body:])
CONTROLLER = "src/components/iosSettings/IosDeviceController.tsx"
after(CONTROLLER, 'import { watchDownloadNetwork } from "../../lib/downloadPolicy";\n', 'import { watchPauseFade } from "../../lib/audio/pauseFade";\n')
after(CONTROLLER, "  useEffect(watchDownloadNetwork, []);\n", "  useEffect(watchPauseFade, []);\n")

# 4. Similar songs in endless radio, from ListenBrainz' open data.
RADIO = "src/lib/musicRadioSession.ts"
after(RADIO, 'import { growPool, nextAnchor, nextBatch, radioAnchors } from "./musicRadioPlanner";\n', 'import { withSimilarSongs } from "./similarSongs";\n')
replace(
    RADIO,
    '    const ranked = await rankMusicCandidates(candidates, "radio").catch(() => candidates);\n',
    '    const own = await rankMusicCandidates(candidates, "radio").catch(() => candidates);\n'
    "    const ranked = await withSimilarSongs(own, ctx.seed, (track) => {\n"
    "      const id = videoIdOf(track);\n"
    "      return !ctx.queueIds.has(id) && !this.seen.has(id) && !ctx.isHidden(track);\n"
    "    });\n",
)
after("src-tauri/src/api/lyrics_http.rs", '    "artwork.boidu.dev",\n', '    "labs.api.listenbrainz.org",\n')

# 5. A song WebKit calls undecodable has a dead link more often than a wrong format.
after(ENGINE, "  getErrorCode(): number | null {\n    return this.active.el?.error?.code ?? null;\n  }\n", "\n  /** The address of the song that plays, for asking the server what is wrong with it. */\n  currentUrl(): string | null {\n    return this.active.el?.currentSrc || null;\n  }\n")
after(MUSIC, 'import { pauseMusic, playMusic } from "../lib/audio/pauseFade";\n', 'import { isDeadLink } from "../lib/musicLinkCheck";\nimport { IS_MOBILE_RUNTIME } from "../lib/platform";\n')
replace(MUSIC, "  _onPlaybackError: () => {\n", "  _onPlaybackError: async () => {\n")
replace(
    MUSIC,
    "    const failure = classifyMediaFailure(code, navigator.onLine);\n    const source = lastMusicStreamSource(videoId);\n",
    "    const source = lastMusicStreamSource(videoId);\n"
    "    let failure = classifyMediaFailure(code, navigator.onLine);\n"
    "    if (IS_MOBILE_RUNTIME && failure === \"decode\" && (await isDeadLink(videoId, musicAudioEngine.currentUrl(), source?.mimeType ?? null))) {\n"
    '      failure = "link";\n'
    "    }\n"
    "    // Another song may have been picked while the server was asked.\n"
    "    if (get().currentTrack !== currentTrack || get().loadingStreamId !== null) return;\n",
)
LIB = "src-tauri/src/lib.rs"
after(LIB, "mod errors;\n", "mod ios_live_radio;\nmod ios_music_clients;\n")
PLAYBACK = "src-tauri/src/api/innertube/music/playback.rs"
after(PLAYBACK, "use crate::errors::{AppError, AppResult};\n", "use crate::ios_live_radio;\nuse crate::ios_music_clients;\n")
replace(
    PLAYBACK,
    "        for client in gated_last(clients::DIRECT_AUDIO_CLIENTS, |client| client.name) {\n",
    "        let ladder = gated_last(clients::DIRECT_AUDIO_CLIENTS, |client| client.name);\n"
    "        for client in ios_music_clients::failed_last(ladder, |client| client.name) {\n",
)
replace(
    PLAYBACK,
    "                ClientAnswer::Playable(info) => return Ok(*info),\n",
    "                ClientAnswer::Playable(info) => {\n"
    "                    ios_music_clients::note_client(video_id, client.name);\n"
    "                    return Ok(*info);\n"
    "                }\n",
)

# 9. A live stream, a 24/7 radio for instance, plays its live playlist (ios_live_radio.rs).
replace(
    PLAYBACK,
    '        let streaming = &res["streamingData"];\n        let Some((format, url)) = pick_audio_format(',
    "        if let Some(manifest) = ios_live_radio::live_manifest(&res) {\n"
    "            let info = ios_live_radio::stream_info(video_id, manifest, client.name, client.user_agent).await;\n"
    "            return ClientAnswer::Playable(Box::new(info));\n"
    "        }\n\n"
    '        let streaming = &res["streamingData"];\n        let Some((format, url)) = pick_audio_format(',
)
replace(
    "src-tauri/src/commands/music.rs",
    "    // Register the upstream audio URL with the shared proxy and rewrite to a\n",
    "    if let Some(playlist) = crate::ios_live_radio::local_playlist(&info, &streaming_manager) {\n"
    "        info.audio_url = playlist;\n"
    "        info.user_agent = String::new();\n"
    "        return Ok(info);\n"
    "    }\n\n"
    "    // Register the upstream audio URL with the shared proxy and rewrite to a\n",
)
replace(
    "src-tauri/src/streaming/proxy.rs",
    "    let fill_ahead =\n"
    "        target_url_override.is_none() && !head_only && manager.fill_ahead.allows(&token);\n"
    "    let target_url = target_url_override.unwrap_or_else(|| match &session.kind {\n"
    "        StreamSessionKind::Remote { remote_url } => remote_url.clone(),\n"
    "        StreamSessionKind::Inline { .. } | StreamSessionKind::Local { .. } => String::new(),\n"
    "    });\n",
    "    let is_override = target_url_override.is_some();\n"
    "    let fill_ahead =\n"
    "        !is_override && !head_only && manager.fill_ahead.allows(&token);\n"
    "    let target_url = target_url_override.unwrap_or_else(|| match &session.kind {\n"
    "        StreamSessionKind::Remote { remote_url } => remote_url.clone(),\n"
    "        StreamSessionKind::Inline { .. } | StreamSessionKind::Local { .. } => String::new(),\n"
    "    });\n"
    "\n"
    "    if session.content_type == crate::ios_live_radio::PLAYLIST_TYPE {\n"
    "        if !is_override || crate::ios_live_radio::is_playlist_url(&target_url) {\n"
    "            let proxy_base = format!(\"http://127.0.0.1:{}{path}\", manager.get_port());\n"
    "            let ua = user_agent_for_media_url(&target_url, &session.user_agent);\n"
    "            return match crate::ios_live_radio::fetch_rewritten_playlist(&target_url, &ua, &proxy_base).await {\n"
    "                Ok(body) => write_full_body(&mut socket, crate::ios_live_radio::PLAYLIST_TYPE, \"no-cache, no-store, must-revalidate\", &body, head_only).await,\n"
    "                Err(status) => write_status_only(&mut socket, status, \"Bad Gateway\", \"Failed to proxy live playlist\").await,\n"
    "            };\n"
    "        }\n"
    "        let mut segment_session = session.clone();\n"
    "        segment_session.content_type = \"application/octet-stream\".to_string();\n"
    "        return relay_remote(\n"
    "            &mut socket,\n"
    "            &client,\n"
    "            &manager,\n"
    "            &segment_session,\n"
    "            &target_url,\n"
    "            head.range.as_deref(),\n"
    "            &path,\n"
    "            head_only,\n"
    "        )\n"
    "        .await;\n"
    "    }\n",
)
CONTROLS = "src/components/music/sheet/mobile/PlaybackControls.tsx"
after(CONTROLS, 'import { formatTime } from "../../../../lib/musicFormat";\n', 'import { isOnAir } from "../../../../lib/liveRadio";\n')
after(
    CONTROLS,
    "  const { progress, duration, isPlaying, remote } = useShownPlayback();\n",
    "  const onAir = useMusicPlayerStore((s) => !remote && isOnAir(s.currentTrack, s.duration));\n",
)
replace(
    CONTROLS,
    "  const dragging = preview !== null;\n  return (\n",
    "  const dragging = preview !== null;\n  if (onAir) return <LiveLine />;\n  return (\n",
)
replace(
    CONTROLS,
    "/** The timeline with previous, play/pause and next;",
    "/** In the timeline's place, and as high, for a live stream: it has no length and nothing to seek in. */\n"
    "function LiveLine() {\n"
    '  const line = "h-[3px] flex-1 rounded-full bg-[color-mix(in_srgb,var(--player-ink)_24%,transparent)]";\n'
    "  return (\n"
    '    <div className="flex h-[38px] items-center gap-3 text-xs font-semibold text-[var(--player-ink)]">\n'
    "      <span className={line} />\n"
    '      {getString("live_badge")}\n'
    "      <span className={line} />\n"
    "    </div>\n"
    "  );\n"
    "}\n\n"
    "/** The timeline with previous, play/pause and next;",
)

print("ios-music-extras: done")

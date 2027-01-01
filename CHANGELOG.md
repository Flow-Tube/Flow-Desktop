# Changelog

All notable user-visible and architectural changes to **Flow for iOS** since the initial fork from [Flow-Tube/Flow-Desktop](https://github.com/Flow-Tube/Flow-Desktop) and the import of [Enumave/FlowiOS](https://github.com/Enumave/FlowiOS) are documented here.
Add a short one-liner with the issue or PR number (`#n`) under `Unreleased` in the same PR.

---

## [Unreleased]

- Sync Flow Desktop through `3dfa9ec3`: paste YouTube links in Search for a live preview, open a channel's Videos or About tab from video descriptions, play/follow/share artists from Search top results, show up to 20 popular songs, latest release, song durations, play/audience counts, and MusicBrainz/Last.fm artist facts on artist pages (#259).

---

## [0.1.0-beta4-ios.20261231.2] — 2026-12-31

- Play Shorts via HLS directly into the native iOS player, retry failed Short streams with a fresh link resolve instead of entering a black-screen 500 ms auto-skip loop, and improve opening Shorts from links and Subscriptions (#255).
- Hand the Short's default or preferred audio track to the native iOS player on initial load so multi-track Shorts immediately play the language shown in the Shorts audio menu instead of defaulting to English (#248).
- Start widget music playback (such as Daily Mix) straight in the native iOS player on a cold background launch, fall back when WebKit audio stays silent, and prevent paused tracks from restarting when a pending `play()` resolves (#249).
- Keep toast notifications clear of the floating video player when it sits in a bottom corner so toasts no longer cover the PiP frame or its controls (#247).
- Add a guided first-start app tour with arrows pointing to Flow's main controls (tabs, search, notifications, settings, profile) that can be skipped or restarted anytime from **Settings → About → App tour** (#250).

---

## [0.1.0-beta4-ios.20261231] — 2026-12-31

- Correct about 340 more wrong German texts from Flow Desktop, such as `Wohnung` for the flat equalizer preset, and draw symbols for **Audio only** and **Play incognito** in the native menus (#243).
- Bring in Flow Desktop up to `a9bb22b2`: play a video or song **incognito** from its menu (also when only its sound plays), choose a frame of the video as its thumbnail under **Settings → Appearance → Cards**, carry on when YouTube refuses a song's link, and show long rows in right-to-left languages completely (#234).
- Show the last hard-coded English texts in German too: the `Subs` and `Library` tabs, the playlist, album and saved Shorts pages, chapters, subtitles and SponsorBlock dialogs (#227).
- Correct 160 wrong or formal German texts that came from Flow Desktop, such as `Sie werden unbeliebt sein` for a removed like (#239).
- Translate the rest of the app into German (about 3,500 texts), check in CI that none is missing, and give the onboarding buttons room on narrow screens (#227).
- Make only one playlist or album when Create is tapped twice, limit their names to 150 characters, and wrap long names without spaces on playlist cards (#226).
- Fix the crash on start when the interface is opened in a plain browser (`?adaptive=1` preview) and title that page `Flow for iOS` (#225).
- Require at least a 7-character commit prefix in `ios_updates::commit_matches` so empty or short `target_commitish` values cannot suppress update checks (#195).
- Reject MyMemory translation responses with non-200 `responseStatus` or exhausted quota so warning messages are not cached or shown as translations (#194).
- Allow CarPlay and Siri latest-channel-video lookups to resolve by explicit `channel_id` when `channel_query` is empty (#193).
- Mark the first successfully served HLS audio track as `DEFAULT=YES,AUTOSELECT=YES`, derive stream-inf audio codecs/bitrate from it, and escape fallback language-code names (#192).
- Deduplicate repeated channel IDs within imported backup `subscription_channels` lists (#190).
- Reject MKV clip downloads whose start timestamp is past the end of the video track instead of silently saving the final GOP (#189).
- Fix SRT millisecond formatting for short WebVTT fractional timestamps (`.5` -> `,500`) and prevent UTF-8 panics on non-ASCII cue lines (#188).
- Add mobile Shorts **Clear screen** mode (long-press center ~1s to open Shorts menu and hide/restore all overlays) and lockable edge **2x speed** (long-press left/right edge for 2x and slide down to lock until unlocked or switching Shorts) (#180).
- Keep Wi-Fi-only paused downloads held while offline instead of resuming them before Wi-Fi returns, and clamp stored download thread counts to the valid 1–8 range (#207).
- Harden legacy JSON and FreeTube backup import parsers against null or malformed entries, invalid `timeWatched` timestamps, and query/fragment suffixes on video and channel IDs (#206).
- Add an opt-in **Shorts tab** toggle (off by default) under **Settings → Appearance → Navigation bar** to optionally show Shorts in the iOS bottom navigation bar (#182).
- Rebase stale iOS sandbox container paths when restoring/retrying download jobs, cleaning orphaned partial files, resolving custom download folders, and retagging or discovering earlier downloads (#187).
- Prevent cancelled audio downloads or failed audio clip trims from silently saving the raw untrimmed stream as a completed download (#184).
- Prevent a Swift runtime crash in `FlowChannelQuery` when widget snapshots contain duplicate channel IDs, and deduplicate `subscribedChannels` when building snapshots (#191).
- Prevent `validateClipRange` from returning inverted or zero-length clip ranges at duration boundaries or when video duration is unknown (#185).
- Stack `Go to channel` and `Subscribe` below the channel name row in `SearchCreatorCard` on narrow mobile viewports so the channel name is never hidden behind the buttons, and add German `Zum Kanal` translation (#175).
- Route tapped Short system notifications to the dedicated Shorts player (`/shorts/:id`) instead of `/watch/:id`, and cap vertical video player height on mobile Watch pages so metadata, action buttons, and comments remain reachable (#174).
- Add **Add to playlist** action and native iOS long-press context menu to in-app notifications so notified videos can be added to Watch Later, any existing playlist, or a new playlist (#164).
- Open the full player (full-screen Music player, full-screen Audio-Only player, Watch page, or Shorts) instead of staying in the mini player when tapping the iOS Now Playing widget (#170).
- Redesign the Audio-Only player (`AudioOnlyCard`) as a full-screen edge-to-edge iOS player sheet with ambient artwork backdrop and glass header controls matching Flow's full-screen Music player (#169).
- Collapse the Watch page Queue panel into an expandable bar instead of hiding it completely when closed, and keep the channel subscriber count on a single line (#168).
- Add localized iOS system notification quick actions (**Watch Later**, **Add to playlist…**, and **New playlist…**) for new-video notifications (#165).
- Fix overflowing header action buttons (`Find earlier downloads`, `Select`, `Clear all`) on narrow iOS Downloads screens by wrapping the action row with `whitespace-nowrap`, and add German Downloads subtitle/search placeholder strings (#159).
- Show individual videos from downloaded playlists in Downloads and allow opening and playing downloaded playlists offline without an internet connection (#154).
- Relocate stored iOS download media, cover, subtitle, lyrics, and collection folder paths when the iOS app sandbox container UUID changes across updates or reinstalls (#160).
- Prefer playing downloaded videos offline in native `AVPlayer` by default, add a **Downloaded videos** setting (`Prefer downloaded (offline)` / `Stream online`) under **Settings → Playback** with automatic offline fallback, and show and describe the active playback source in the Watch badge and Player Settings sheet (#155).
- Allow hiding individual iOS navigation tabs (Home, Music, Subscriptions, Library) under **Settings → Appearance → Navigation bar** while keeping at least one tab visible and falling back to the first visible start page (#153).
- Sync upstream `Flow-Tube/Flow-Desktop` commits through `cdd39342`: finish videos cleanly when SponsorBlock skips to the end, retry failed live HLS manifests and report unreachable live servers sooner, synchronize Shorts video/audio startup and preserve Shorts playback position/pause/speed across quality changes and real duration, stop Music home shelf builds on leave, read new Shorts second-row view counts and Spanish view counts/dates, show hidden likes as Hidden (`Ausgeblendet`) in Watch/Shorts/mobile description sheets, display video categories next to hashtags with an iOS Settings toggle and German translations, add keyboard arrow page scrolling, and adapt the iOS port pipeline for horizontal chip rows and top tabs (#151).
- Trim unbalanced trailing parentheses from YouTube Music artist About URLs (e.g. Wikipedia links like `Cro_(Rapper))`) and add missing German translations for the Artist page (`Folgen`, `Alle anzeigen`, `Ähnliche Künstler`, etc.) (#148).
- Fix the iOS Artist page hero header and About section so the circular avatar is never clipped at the top, long artist names, subscriber/monthly listener info, and action buttons wrap cleanly within the viewport, and long About biographies, URLs, and link chips never clip horizontally or vertically (#142).
- Prevent unexpected music playback pauses while Flow runs in the background on iOS by resuming WebKit music after `AVAudioSession` interruptions with `shouldResume`, stopping `FlowRest` from deactivating `AVAudioSession` while music is starting, holding a lightweight background task during background track transitions/radio refills/recovery, preferring native AAC streams on iOS WebKit, bypassing throttled pause fades while hidden, and retrying transient `play()` rejections once (#144).
- Fix the iOS Lock Screen Play/Pause button staying stuck on Play after an external playback device pauses and resumes music in the background by stopping macOS wake-suppression guards from rejecting mobile resumes, bouncing `navigator.mediaSession.playbackState` asynchronously across ticks with accurate `playbackRate`, syncing on `visibilitychange` and `timeupdate` drift, and setting native `MPNowPlayingInfoCenter.playbackState` explicitly (#143).

---

## [0.1.0-beta4-ios.20261228.3] — 2026-12-28

- Show live download progress on iOS via an ActivityKit Live Activity (Lock Screen and Dynamic Island) with an automatic silent local notification fallback when Live Activities are unavailable, plus background completion/failure alerts that open Downloads on tap (#131).
- Redesign the iOS floating download indicator (`DownloadActivity`) as a compact translucent capsule at `z-40` that hides over the full-screen Music Player, fullscreen video, Shorts, watch sheets, Settings, search, modals, toasts, and `/downloads`, and redesign `DownloadActivityDialog` (plus `MusicDownloadDialog` / `CollectionDownloadDialog`) as an `aria-modal="true"` iOS Settings-style sheet with non-overlapping progress and action controls (#130).
- Keep the floating video PiP player and bottom docked bars (including the download indicator) moving smoothly in sync with the native Music Mini-Player when the bottom tab bar hides and returns on scroll, fixing out-of-order mini-player metrics overwrites (#129).
- Sync upstream `Flow-Tube/Flow-Desktop` commits through `847d12d9`: restore per-video Continue Watching playlists (`0065_recent_video_queues.sql`), lazy-load non-initial routes and video/HLS player chunks on startup, reduce idle background work and memory caches, update Tauri to `2.13.1`, and enable `removeUnusedCommands` (#108).
- Immediately publish the target seek timestamp to iOS `MPNowPlayingInfoCenter` during native `AVPlayer` seeks so the Lock Screen scrubber does not briefly snap back while seeking, after reviewing `Enumave/FlowiOS` commits through `b5880ee6` (#107).

---

## [0.1.0-beta4-ios.20261228.2] — 2026-12-28

- Allow banning Shorts globally while whitelisting individual channels for Shorts via **Settings → Feeds & content → Shorts** (`ShortsAllowlistPanel`), the channel header button, or the Subscribe menu, keeping Shorts visible only for allowed channels across channel pages, Subscriptions, and Search (#123).
- Harden and clarify the **Hide navigation bar on scroll** setting under **Settings → Appearance → Navigation bar**: turning it off immediately reveals and pins the bottom navigation bar while scrolling, with clear English/German descriptions and expanded search keywords (#120).
- Redesign iOS album and music collection track rows (`AlbumTrackRow`, `MusicCollectionTrackList`) so duration, Like, and the three-dot menu sit cleanly side-by-side without overlapping, track numbers are not obscured by hover Play icons on touch screens, and the desktop column header is hidden on mobile (#119).
- Start Daily Mix playback immediately from the iOS widget including on cold starts by caching today's Daily Mix locally, warming the first stream in parallel, awaiting audio-engine attachment, clearing rejected autoplay buffering states, and falling back to native `AVPlayer` when background `WKWebView` rejects autoplay (#117).
- Rotate Daily Mixes every calendar day by seeding `music_brain::mixes::daily_mixes` and `expandDailyMix` with the current date (stable within the day, fresh each new day) and refreshing Music home automatically across midnight (#115).
- Prevent the PlayOn devices button in the music player toolbar from disappearing and jumping back in when returning from the background by preserving `server_online` across intentional foreground live-socket reconnects and adding a brief disconnect grace window in `usePlayOnAvailable` (#113).
- Keep the iOS Lock Screen Play/Pause button synchronized with active music playback after external device pause and resume by re-committing `navigator.mediaSession.playbackState` on `playing` events and repairing state drift during position updates (#111).
- Keep Previous and Next Track buttons (instead of 10-second skip buttons) on the iOS Lock Screen during music and music radio playback by omitting `seekforward`/`seekbackward` MediaSession handlers on iOS (#109).
- Redesign the iOS video playlist page to match the YouTube app with a full-bleed ambient cover header, unified Play all / circular action bar, dismissible unavailable-videos banner, drag handles only on editable playlists, and spacious readable video rows (#104).
- Prevent squished multi-column video feeds on narrow iOS windows by treating `grid_columns` as a responsive ceiling in `useAdaptiveGridVars` and disabling accidental pinch-to-resize grid mutations on adaptive mobile layouts (#103).
- Check `redshark-dev/Flow-iOS` GitHub Releases automatically on startup, periodically, and during background refresh: show the latest version under **Settings → About Flow**, trigger signed OTA (`itms-services://`) or TestFlight updates when signed with a paid Apple Developer account, and post a deduplicated "New version available" notification on free Apple ID installs (#95, #96, #97).

---

## [0.1.0-beta4-ios.20261228] — 2026-12-28

- Redesign the iOS download dialog (`DownloadDialogShell`, `VideoDownloadDialog`, `ThumbnailRows`) to match the iOS Settings visual language with a translucent glass header, grouped rounded cards, non-clipping mode selector, `ToggleSwitch` clip toggle, and bottom primary action bar (#88).
- Redesign **Your taste** (`/feed`) and **Extensions** (`/sponsorblock`) on iOS to match the iOS Settings page layout with a translucent glass top bar, grouped rounded cards, and non-overlapping stat cards (#87).
- Keep the iOS Settings search bar and floating video PiP aligned directly above the music mini-player by emitting updated mini-player metrics when the native tab bar hides/shows and dynamically syncing `--ios-page-bar-height` (#86).
- Return from Audio-Only mode to the normal Watch video view (`/watch/:videoId`) at the current timestamp and playback speed instead of opening floating Picture-in-Picture (#85).
- Fix the cryptocurrency selector on Support Flow so **Monero** and all other coins wrap cleanly inside the card on narrow iPhone screens without overflowing, and add `min-w-0` / `max-w-full` guards to `SegmentedControl` (#84).
- Portal `ProfileEditorDialog` to `document.body` with safe-area padding so tapping **Add profile** from the iOS native profile menu displays the dialog instead of hiding native chrome and leaving the app unresponsive (#83).
- Resuming a video from Continue Watching restores the playlist or queue it was playing in, at the same position and with any shuffled order, instead of playing the video alone (#78).
- Harden iOS background playback and HLS startup after reviewing `Enumave/FlowiOS` commits through `8d69019b`: fall back to detached background audio when automatic Picture-in-Picture fails, use stream `index_range_end` hints with strict HTTP `206` and timeout guards when building local HLS playlists, and pin all GitHub Actions in `.github/workflows/ios.yml` (#77).
- Sync reads its keys again once the iPhone is unlocked or Flow comes to the front, instead of staying off until a restart after iOS launched Flow in the background while locked (#79).
- Add partial / clip video and audio downloads: trim MP4/M4A/MKV outputs, chapters, and WebVTT/SRT subtitles to a chosen start/end timestamp range directly from `VideoDownloadDialog` (#70, #71, #72, #73).
- Remove the redundant `NativePipPlaceholder` overlay from iOS Picture-in-Picture after reviewing `Enumave/FlowiOS` commits through `08b66a2c` (#65).
- Add missing German translations for the Notifications settings page and the remaining iOS Settings pages in `ios-strings/de-shared.json` (#63).
- Screens loading the subscription feed at the same time share each channel's feed, and feeds pause for a minute when YouTube refuses them, so YouTube no longer answers every channel with 503 (#66).
- Check the subscriptions for new uploads while the app is in the background, whenever iOS allows it, and right away when an overdue Flow is opened again (#59).
- Ask for permission to show new-upload notifications, show them with the thumbnail and grouped by channel, open the video on a tap, and stop a tap on an older notification or the bedtime reminder from crashing the app (#58).
- Add playlist card color setting (`Artwork` / `Soft` / `Theme`) and independent list/grid view toggles for video and music playlists, completing the Flow for Android feature parity milestone (#48, #52).
- Add per-song animated artwork picker and manual release search (title, artist, album) in the music player menu (#51).
- Add `Liquid` animated cover-color pool background, customizable `Lyrics color` (`Artwork` / `Controls` / `Neutral`), and `Colored song title` option to the music player (#50).
- Log video buffering stalls (timestamp, video position, and duration) in playback diagnostics reports and display estimated data usage per quality inside `VideoDetailsDialog` (#49).
- Port `Enumave/FlowiOS` (`2026-12-25`) native player improvements: clear/restore `WKWebView.underPageBackgroundColor` on iOS 15+, attach the `<video>` facade in pending mode immediately on takeover (avoiding WebKit double-starts and buffering seeks/play/pause/rate/volume until `AVPlayer` opens), and apply inline `!important` hole background clearing with restoration (#46).
- Add native iOS Shorts Picture-in-Picture (top-bar & 3-dot menu controls, automatic PiP, portrait 720p/1080p HLS short-side fix, native looping), full Lock Screen / Now Playing metadata with Previous/Next track controls, and automatic/on-demand CarPlay Audio-Only playback for Shorts with queue, autoplay, SponsorBlock, and exact-timestamp return to video (#44).
- Add Flow for Android feature parity and polish on iOS: `AudioOnlyCard` with chapters/queue/speed/sleep timer, fine scrubbing, rewind on resume, native background SponsorBlock for Audio-Only, CarPlay Settings guide, saved comments, merged playlists, custom playlist covers, unfinished videos, Apple Music & Braccato lyrics animations, song gap, fade on pause, ListenBrainz similar songs, moving music video covers, full-cover music error UI, live radio HLS proxy, art app icons, Home feed autoplay, customizable watch buttons, moving docked bars, and horizontal Settings slide transitions (#44).
- Add reproducible Nix dev shell (`flake.nix`, `.envrc`), executable `./check` verification script (Python AST checks, version check, temporary-copy `ios_apply_port.sh` dry-run, patched `vitest` + `tsc`/`vite build`), CI workflow (`ci.yml`), PR size gate (`pr-size.yml`), and fix the two pre-existing patched test failures (`direction.test.ts`, `watchRouteSync.test.ts`) (#29, #31).
- Remove automatic weekly `upstream/main` merging from `.github/workflows/ios.yml` as Flow for iOS transitions to a standalone Hard Fork (#29, #31).
- Add daily upstream watcher workflow (`upstream-watch.yml`, `scripts/upstream_watch.py`) to track new commits in `Enumave/FlowiOS` and `Flow-Tube/Flow-Desktop` and open/update GitHub review issues automatically (#30).
- Replace inherited desktop `README.md`, `AGENTS.md`, `CLAUDE.md`, `IOS.md`, and GitHub issue/PR templates with Flow for iOS Hard Fork versions (#32, #35).
- Add project documentation in `docs/plan.md`, `docs/architecture.md`, `docs/features.md`, and `docs/design.md` (#33).
- Add this complete chronological `CHANGELOG.md` from the initial fork to the present (#34).

---

## [0.1.0-beta4-ios.20261224] — 2026-12-24

### CI & Build Reliability
- **Unified CI & local Mac build script (`795723cb`):** Switched `.github/workflows/ios.yml` to run the same `scripts/ios_local_build.sh device` pipeline used on local Macs, fixing divergent Rust settings and 36-minute export failures.
- **Automatic macOS runner retries (`19cbe6cf`):** Added `.github/workflows/ios-retry.yml` to automatically retry `ios.yml` up to 20 times (alternating between `macos-15` Apple Silicon and `macos-15-intel` runners) whenever GitHub fails to assign a macOS runner within 15 minutes, while leaving real build failures and manual cancellations untouched.

### Picture-in-Picture & Gestures (#28)
- **Inline return from automatic PiP (`0e162a01`):** Videos that entered floating Picture-in-Picture automatically upon leaving the app now return inline when reopening Flow and continue at the same playback speed; PiP started manually via the PiP button stays floating (adapted from `Enumave/FlowiOS` up to `b9d96129`).
- **Web-player PiP retries on backgrounding (`0e162a01`):** When the page's web player is active, leaving the app retries requesting PiP up to 3 times (`nativePip.ts`, `nativePip.test.ts`) to overcome iOS backgrounding races.
- **Single-swipe Home gesture (`61b14443`):** Removed the double-swipe hold-back while inline web video plays so the first swipe up returns directly to the Home Screen (fullscreen still guards the first swipe against accidental exit).

### CarPlay, Home Screen Widgets, Audio-Only Videos & Siri Intents (#27)
- **Three iOS 17+ Widgets (`17e8197e`):** Added `FlowWidgetExtension.appex` (`src-tauri/ios/widget/`) for CarPlay, the Home Screen, and StandBy:
  - **Now Playing (`FlowPlaybackWidget.swift`):** Shows the currently playing video or track with 15s/30s skip controls for videos and track skip controls for music.
  - **Quick Start (`FlowQuickStartWidget.swift`):** One-tap launch buttons for Subscriptions, Watch Later, Daily Mix, and Liked Songs.
  - **Listen to Videos (`FlowVideosWidget.swift`):** Surfaces the current unfinished video and newest subscription upload for immediate audio-only playback.
- **Siri AppIntents & CarPlay Bridge (`17e8197e`):** Added `FlowAppIntents.swift`, `FlowCarPlayShared.swift`, `FlowCarPlayBridge.h`/`.m`, `src-tauri/src/ios_carplay.rs`, `ios-carplay.py`, and `src/lib/iosCarPlayBridge.ts` (with unit tests).
- **Dynamic App Group & Xcode Extension Wiring (`17e8197e`):** Added `scripts/ios_carplay_xcode.py` to inject `FlowWidgetExtension.appex` into the generated Xcode project, embed the App Group entitlement in unsigned IPAs, and resolve the active App Group dynamically from the provisioning profile so AltStore and iLoader sideloads work cleanly.
- **Audio-Only Video Mode (`17e8197e`):** Added `useAudioOnlyVideoStore.ts`, `AudioOnlyBar.tsx`, and `iosListenSources.ts` with a headphones toggle in the mini-player that switches videos into continuous audio-only listening with a slim bar to return to video at the exact timestamp; routes audio-only transport directly to native playback, uses background silent mix audio for widget commands, and avoids activating the app audio session during WebKit music playback.
- **Premiere Countdown (`ff441a66`):** Upcoming YouTube premieres now render as a compact countdown with a single button row that fits cleanly inside the 16:9 mobile player instead of an overflowing error box (`MobilePlayerError.tsx`).

### Search Overlay
- **Keyboard-aware Search suggestions scrolling (`bcc06c9e`):** Bounded `#search-suggestions` inside `NativeGlassSearchSuggestions`'s flex container between `--ios-topbar-height` and `--ios-keyboard-height` so lower sections (such as *On YouTube Music*) stay scrollable above the iOS keyboard; dismisses the native search keyboard on vertical drag without exiting search mode and resyncs `WKWebView`'s scroll layer when the keyboard hides.

---

## [0.1.0-beta4-ios.20261223.3] — 2026-12-23

- **Opaque loading player (#24 — `8eebfc00`):** Added solid `bg-chrome-black` to the docked mobile `GlobalVideoPlayer` frame and resynced native player clip-path cutouts on scroll so related video cards never bleed through while a video is loading.
- **Complete Settings link & page search (#25 — `8eebfc00`):** Indexed all iOS Settings navigation links, page paths, section titles, and keywords with typo tolerance (`src/components/iosSettings/search.ts`) so searching terms like `sync` finds *Sync devices* and jumps straight to the target page.
- **Fixed video auto-pause after joining Flow Sync Server (#26 — `8eebfc00`):** Disabled `MediaEqEngine` on iOS (`IS_MOBILE_RUNTIME`) so synced desktop `eq_state_json` never creates a `WKWebView` `AudioContext` / probe `<audio>` element that steals `AVAudioSession` and pauses native `AVPlayer` after ~1 second.

---

## [0.1.0-beta4-ios.20261223.2] — 2026-12-23

- **Play On reconnect on app resume (#21 — `d0db03f8`):** Fixed `ios_bonjour.rs` resume signaling and immediately reopened dropped Flow Sync server live sockets upon returning from sleep, preventing 25-second Play On handoff timeouts.
- **Shorts audio/video start synchronization (#22 — `d0db03f8`):** Kept separate adaptive Shorts `<audio>` tracks paused until `<video>` is actually playing (and while buffering) so Shorts no longer start audio early and snap back to `0:00` (`ShortVideoSurface.mute.test.ts`).
- **AVPlayer refusal stop recovery (#23 — `d0db03f8`):** Detected refused `AVPlayer` stops across `FlowPlayback.m`, `ios_player.rs`, and `nativeVideoFacade.ts` and recovered cleanly instead of looping 1–2s play/auto-pause cycles.

---

## [0.1.0-beta4-ios.20261223] — 2026-12-23

### Privacy & Build Hygiene (#20)
- **Builder path removal (`076813c7`, `644cba10`):** Added `--remap-path-prefix=$HOME=/build` to Rust release builds, stripped local debug symbols (`xcrun strip -S`) from both the app and widget binaries, and added a guard in `scripts/ios_local_build.sh device` that fails the build if the builder's home directory still appears in any binary.

### Lasting Playback, Play On, Scanner, AirPlay & Mobile Sheets (#19, closes #7–#18)
- **Reliable `Info.ios.plist` merge & build pipeline (#7, #13, #18 — `b7aa787b`):** Introduced `scripts/ios_apply_port.sh`, `scripts/ios_info_plist.py` (`merge` + `check`), `scripts/ios_unsigned_project.py`, `scripts/ios_local_build.sh`, and `ios-playback.py` so every build merges and verifies all required iOS Info.plist keys (`UIBackgroundModes`, `NSBonjourServices`, `NSLocalNetworkUsageDescription`, `NSCameraUsageDescription`, `NSFaceIDUsageDescription`, `NSPhotoLibraryAddUsageDescription`, `UIFileSharingEnabled`).
- **Background audio & Picture-in-Picture restoration (#7 — `b7aa787b`):** Restored automatic screen-off background audio playback, stopped background source replacements when leaving the app, and added an explicit Picture-in-Picture button.
- **Session-long playback & seek preservation (#14 — `b7aa787b`, `13e6adf7`, `7e99d27f`, `7590de94`, `c573b46e`, `2ff9c957`):**
  - Added `src-tauri/src/ios_links.rs` and `src/lib/nativeRecovery.ts` so HTTP 403 rejections observed by `AVPlayer` trigger Innertube visitor/client rotation (restricted to iOS-playable clients) and resume at the exact timestamp.
  - Unified initial position resolution (`src/lib/pageStart.ts`) across saved watch positions, handed-over Play On timestamps, and seeks performed before media finishes loading so `AVPlayer` takeover never snaps back to `0:00`.
  - Added frozen-player recovery when `AVPlayer` reports playing while its clock stands still, and stopped treating slow seeks as user pauses.
- **Bonjour LAN discovery & ordered Play On handoff (#18 — `b7aa787b`, `60a7f96b`, `13e6adf7`, `7e99d27f`, `27362b0c`, `7590de94`, `c573b46e`):**
  - Added native Apple `NWBrowser`/`NWListener` Bonjour service discovery (`src-tauri/src/ios_bonjour.rs`, `FlowBonjour.h`/`.m`) that reopens cleanly after app sleep.
  - Serialized outgoing and incoming live sync messages (`useLiveNow.test.ts`, `players.test.ts`, `usePlayOnStore.*.test.ts`) so `pause` and `now` never overtake each other and both devices never keep playing simultaneously after handoff.
  - Sought already-open videos to handed-over positions, routed remote commands to the last-played paused player, displayed the controlled device and state in the remote bar and full music player, and completed missing German Play On strings (`ios-strings/de-shared.json`).
- **AirPlay picker & native Objective-C QR scanner (#12, #13 — `b7aa787b`):** Fixed the AirPlay route picker action (`FlowPlayback.m`) and rewrote the Sync QR scanner in Objective-C (`FlowCamera.h`/`.m`, `ios_camera.rs`) with full camera permission flow and graceful denied/unavailable handling instead of crashing.
- **Mobile UI polish (#8, #9, #10, #11, #15, #16, #17 — `b7aa787b`, `60a7f96b`, `27362b0c`, `7590de94`):**
  - Fixed the unblurred top strip behind the Search bar and made the Search overlay Liquid Glass consistent (#8).
  - Tuned bottom tab bar hide-on-scroll thresholds so it only hides on sustained scrolls, returns when scrolling stops, and stays visible when returning from videos (#9).
  - Hid codec labels (`VP9`/`H264`/`AV1`) inside the compact portrait player quality pill (#10).
  - Compacted `Search → Videos` result cards on phones by removing 2-line description snippets and excess vertical gaps (#11).
  - Redesigned Watch **Chapters** and **Transcript** panels into matching mobile bottom sheets (`MobileWatchSheet.tsx`, `MobileChaptersSheet.tsx`, `useTranscript.ts`) (#15).
  - Redesigned the mobile playback error banner (`MobilePlayerError.tsx`) so text and a single row of actions remain readable inside small frames (#16).
  - Fixed Shorts mute/unmute double-toggling on first tap (`shortsMute.ts`, `ShortVideoSurface.mute.test.ts`) (#17).
  - Blended Watch ambient glow behind titles for readability, fixed German compact view counts (`countText.ts`, e.g. `1,9 Mio.` instead of `19M`), and stopped Watch content from scrolling behind the status bar.

---

## [0.1.0-beta4-ios.20261222] — 2026-12-22

### Phase 2 Flow Android Settings Completed (#6, closes #4)
- **Discovery appetite (`95facd74`):** Added *Your taste → Discovery appetite* (`Focused` / `Balanced` / `Exploratory`) in `src-tauri/src/ios_discovery.rs` and `TastePages.tsx`, tuning FlowNeuro exploration weight, novelty, jitter, extra slots, and discovery queries.
- **Alternate App Icons (`95facd74`):** Added *Appearance → App icon* (`AppIconPicker.tsx`, `FlowDevice.h`/`.m`, `ios_device.rs`, `scripts/ios_app_icons.py`) with 18 selectable icons (17 generated alternate `.appiconset` sets) switched via `UIApplication.setAlternateIconName`.
- **Loading animations (`95facd74`):** Added *Appearance → Loading animation* (`Classic`, `Expressive`, `Pulse`, `Dots`) with live Settings previews and app-wide `data-loading-style` animations (`IosDeviceController.tsx`).
- **Scrolling marquee text (`95facd74`):** Added `MarqueeText.tsx` (with `ResizeObserver` and `prefers-reduced-motion` support) across the mobile music player, music dock, fullscreen video title, and channel labels.
- **Inline translation (`95facd74`):** Added *Language & region → Translation* (`src-tauri/src/ios_translate.rs`, `iosTranslate.ts`, `TranslateControls.tsx`) with an LRU-cached Rust backend supporting Google Translate, MyMemory, Lingva, SimplyTranslate, and LibreTranslate, plus inline *Translate / Show original* toggles on video titles and comments.

### Native Codecs, VP9 Remuxer, Quality Menu & Redesigned Settings (#5, closes #1, #2, #3, refs #4)
- **Native codec detection, VP9 remuxer & AV1 playback (#1 — `c940a8f4`):**
  - Added runtime Apple `VideoToolbox` codec detection (`ios_device.rs`, `FlowDevice.m`, `nativeCodecs.ts`, `ios-codecs.py`) for H.264, VP9, and AV1.
  - Built an on-the-fly Matroska/WebM→fMP4 HLS remuxer (`src-tauri/src/ios_vp9.rs`, `ios_hls.rs`) enabling VP9 playback up to 4K60 in `AVPlayer`, wired AV1 playback, preferred AAC audio tracks on iOS, and added live in-player source switching.
- **Redesigned Quality menu & codec settings (#2 — `c940a8f4`):** Added `MobileQualityPane.tsx` (Variant A) displaying codec labels, grouped resolutions, optional estimated file sizes, ~1–2s in-place resolution switching at the current timestamp, and Settings codec preferences (`CodecChoice.tsx`, `nativeQuality.ts`, `nativeQualityMenu.ts`, `qualityPreferences.ts`).
- **Flow Android Settings hierarchy (#3 — `c940a8f4`):** Restructured iOS Settings (Mockup C — Phase 1) under `src/components/iosSettings/` and `ios-settings.py` with a Spotify-style translucent glass top bar, keyboard-aware search with hit highlighting, app-level Back navigation history (`appHistory.ts`), iOS-specific EN/DE localization (`ios-strings/`), and omitted desktop-only no-op toggles.
- **28/33 Phase 2 Flow Android settings (#4 — `c940a8f4`):** Added biometric App Lock (`FlowDevice.h`/`.m`, Face ID / Touch ID), Daily Watch Limit & Wellbeing (`wellbeing/dailyLimit.ts`), DeepFlow search toggle (`DeepFlowSearchToggle.tsx`), video card feedback buttons (`CardFeedback.tsx`), download network policies (`downloadPolicy.ts`), theme palettes (`ThemePalettes.tsx`), SponsorBlock details (`SponsorBlockDetails.tsx`), lyrics provider settings (`LyricsProvidersBlock.tsx`), and device info (`DeviceInfoCard.tsx`).

### Native Liquid Glass Music Player, Menus & Sheets
- **Apple Music-style Liquid Glass music player & native menus (`c52551d3`):**
  - Built native UIKit transport buttons, song menus, lyrics options, and equalizer sheets (`FlowPlayerGlass.h`/`.m`, `ios_glass/player.rs`, `src/components/music/sheet/mobile/`) layered over `MobileFullLayer.tsx`, with interactive drag-down dismissal and spring bounce-back.
  - Added native UIKit menus and sheets (`FlowMenusGlass.h`/`.m`, `ios_glass/menus.rs`, `GlassCardMenu.tsx`, `NativeNotificationsSheet.tsx`, `NativePlaylistSheet.tsx`, `nativeProfileMenu.ts`, `nativeMenus.ts`, `nativeListSheet.ts`) for card menus, profile menu, notifications, and "Save to" playlist selection.
  - Added Flow's logo in the top bar on tab pages, native iOS pasteboard copy support, and left-aligned lyrics.

### Upstream Sync & Mobile Surfaces
- **Upstream Flow Desktop sync (`08978e80`):** Merged `Flow-Tube/Flow-Desktop` up to `22644881` (22 commits past `e57ea80c`).
- **Mobile Music, Channel, Library & Simulator QA polish (`40f1dddc`, `95c992eb`):** Added initial `MobileFullLayer.tsx`, YouTube-iOS-style compact `ChannelHero` and full-width scrollable `ChannelTabs` with collapsible mobile search, one-tap mobile Library quick-access shortcuts bar, `data-flow-glow-host` cutout support for native `AVPlayer`, vertical mobile `RecapEntryCard`, touch-safe `MusicItemCard` spacing, and streamlined `IOS.md` installation instructions (retiring temporary `docs/ios-testing.md` / `docs/ios-test-results.md`).

---

## [0.1.0-beta4-ios.20261220] — 2026-12-20

### Upstream Syncs
- **Flow Desktop syncs (`d39d0362`, `75d3dfc9`, `371d91c3`):** Synced `Flow-Tube/Flow-Desktop` through `3a87da90` and `e57ea80c` (1,142 upstream commits including SABR streaming refactors, subscription group trees, and page-token minter), patched the `page_token` minter for iOS in `ios-port.py`, and updated `ios-ui.py` and `ios-player-hls.py` snippets.

### Native Liquid Glass Chrome & Mobile UI Overhaul
- **iOS 26+ Liquid Glass chrome (`12721ca0`):**
  - Implemented `src-tauri/src/ios_glass/` (`tab_bar.rs`, `top_bar.rs`, `mini_player.rs`, `menu.rs`, `mod.rs`) and `src/lib/nativeGlass.ts`: floating `UITabBar` with SF Symbols, theme polarity + accent tint sync, spring animations, and iOS 15–18 blur fallback; floating `UIGlassContainerEffect`/`UIGlassEffect` top bar with status-bar scrim, Back/Menu switching, unread notification badge, and native `UITextField` search pill; floating Liquid Glass Music Mini-Player bar with iPad rail support; native `UIAlertController` overflow action sheets.
  - Added `NativeGlassSearchSuggestions.tsx`, stabilized mini-player cutouts against bleed-through, and applied an edge-to-edge layout sweep across Watch, Shorts, Library, and playlists (`ios-liquid-glass.py`).
- **Flow Android-style Watch sheets, mobile menus & native Share (`7df2e148`):** Added `MobileDescriptionSheet.tsx` (`...more` under Watch title), `MobilePlayerSettingsSheet.tsx` (Player Settings, Sleep Timer, Play On, Stats for Nerds) coordinated by `useWatchSheetStore.ts`, slide-up `MobileMediaSheet.tsx` for all 3-dot card menus, native `UIActivityViewController` share sheet (`share_link_ios`), safe-area-clamped menus/dialogs/toasts, and hid desktop "Open in new window/tab" actions.
- **YouTube-style Shorts viewer, Lock-Screen Now Playing, Audio Tracks & Downloads (`254f0b0d`):**
  - Built full-bleed `MobileShortPlayer.tsx` with translucent top bar, right action rail + channel disc, inline Subscribe pill, and bottom-sheet comments/descriptions.
  - Published full `MPNowPlayingInfoCenter` metadata + async `MPMediaItemArtwork` and wired `MPRemoteCommandCenter` transport controls.
  - Added multi-track AAC audio language switching (`ios_hls.rs`, `native_player_select_audio_track`, `nativeAudio.ts`).
  - Kept portrait videos and livestreams in portrait on fullscreen tap; eliminated white flashes on video open via a 1×1 hidden `WKWebView` for BotGuard/n-sig jobs (`ios_chrome.rs`).
  - Delivered iOS download parity (`Documents/Flow/{Videos,Music,Thumbnails}`, Files app exposure, Photos save permission, native export sheet, mobile download dialogs).
  - Refined the bottom tab bar to 4 focused tabs (`Home`, `Music`, `Subs`, `Library`) with `Explore` in Home's `AdaptiveChipRow`, hid native chrome behind modals, and disabled `WKWebView` input focus zoom.
- **Mobile History, Ambient Glow, Tap-Freeze & Layering Fixes (`21d558b7`, `e66498f8`):** Added `native_player_sample_frame` for ambient glow sampling, redesigned Watch History into compact mobile day-grouped vertical rows (`History.tsx`, `HistoryDateGroup.tsx`), fixed video tap freeze, added landscape settings drawer, dark Shorts menus, lifted `PlayingElsewhereBar` above native bottom chrome, and ensured leaving any `/watch/` route minimizes the docked player.
- **QR Scanner, Fullscreen/Landscape, Play/Pause Sync & Collapsible Comments (`b6e4d2ec`):** Added initial native `AVCaptureSession` QR scanner (`ios_camera.rs`, `NativeCameraScanner.tsx`), responsive Sync device list (`Flow (iOS)` default name), serialized HLS/`AVPlayer` play/pause IPCs, transparent fullscreen `#flow-player-root`, auto-landscape rotation (`usePhoneLandscapeFullscreen.ts`), compact iPhone mini-player (~212px, rounded corners, diff-based clip paths), and lazy-loaded `CollapsibleComments.tsx`.

---

## [0.1.0-beta4-ios.20261219.4] — 2026-12-19

### Native AVPlayer & HLS Streaming
- **Native `AVPlayer` takeover (`3d2cc6a0`):** Replaced the prototype MP4 test player with full native `AVPlayer` playback for HLS videos behind the WKWebView (preserving React controls, subtitles, and SponsorBlock via `nativeVideoFacade.ts`), including mini-player cutout rendering, playback audio session, screen-off background audio, lock-screen title/channel, 30s forward buffering, and web-player fallback.
- **Live streams & HLS Quality menu (`f26d5448`):** Enabled live broadcasts in native `AVPlayer` (endless duration, seekable live window, live-edge start) and wired the Quality menu and quality setting to `AVPlayerItem.preferredMaximumResolution`.
- **HLS playlist synthesis (`484d7850`, `b2cb83b6`):** Added `ios-player-hls.py`, `src-tauri/src/ios_hls.rs`, and `src/lib/nativeHls.ts` to prefer YouTube HLS playlists and synthesize local HLS playlists over H.264 + AAC streams (fixing `ManagedMediaSource` stalls, slow startup, and SponsorBlock skip freezes), plus fast AAC music startup.

### System Integrations & Test Fixes
- **Backup file import (`96208d0e`, `b2cb83b6`):** Added `ios-import.py` and `src/lib/pickedPath.ts` to convert `file://` URLs returned by the iOS document picker into real filesystem paths so Flow backup restores work at first launch.
- **Apple Keychain support (`20edc46b`):** Wired iOS to the protected system keychain store so creating and joining Sync groups succeeds without keychain errors.
- **Layout alignment & test suite cleanup (`4577ef82`, `0b168c93`, `18b33066`, `f42d34ac`):** Fixed 5 skipped layout edits across Home, Continue Watching, Shorts shelf, and Watch pages, surfaced `SKIPPED` lines as CI warnings, removed the always-on PiP debug overlay, and fixed 6 failing port unit tests.

---

## [0.1.0-beta4-ios.20261219] — 2026-12-19

### Initial Fork & First Unsigned IPA Build
- **Fork & `Enumave/FlowiOS` import (`d58a97f1`):** Forked [Flow-Tube/Flow-Desktop](https://github.com/Flow-Tube/Flow-Desktop) at `193a5f1b` (`v0.1.0-beta4`) and imported the 48-file GPL-3.0 iOS port from [Enumave/FlowiOS](https://github.com/Enumave/FlowiOS) (build-time patch scripts `ios-port.py`, `ios-ui.py`, `ios-adaptive.py`, `ios-home-cards.py`, `ios-immersive.py`, `ios-mini-controls.py`, `ios-mini-player.py`, `ios-mini-player-size.py`, `ios-no-sideways-scroll.py`, `ios-sheet-fade.py`, `ios-watch-layout.py`; Rust bridges `ios_chrome.rs`, `ios_player.rs`; adaptive navigation, top bar, window size classes, touch gestures, level HUD, seek filmstrip, native player/PiP foundations, and `Assets/ios-icon.png`). Extracted the 3 direct upstream modifications (`Cargo.toml`, `App.css`, `GlobalVideoPlayer.tsx`) into `ios-shared-edits.py` so shared files remained clean in Git.
- **First release workflow & iOS compilation fixes (`b08f4207`, `c4475617`, `61007105`, `8dfadcc6`):**
  - Updated all port scripts to current Flow Desktop `main`, set the bundle identifier to `dev.redshark.flow`, added `IOS.md`, and created `.github/workflows/ios.yml` to build and publish unsigned `Flow-iOS.ipa` releases.
  - Enabled `rquickjs-sys` `bindgen` for `aarch64-apple-ios`, skipped desktop-only `window_chrome.rs` `set_decorations` calls on mobile, and fixed GitHub Release publishing to target `redshark-dev/Flow-iOS`.

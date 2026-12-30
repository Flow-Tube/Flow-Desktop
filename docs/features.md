# Features

Flow for iOS brings Flow Desktop's privacy-first YouTube and YouTube Music experience to iPhone and iPad with native iOS playback, chrome, and system integrations.

## Video Playback

- **Native AVPlayer & Codecs:** Hardware-accelerated playback with runtime H.264, VP9 (via on-the-fly WebM→fMP4 HLS remuxing), and AV1 detection, live stream support, multi-track AAC audio language switching, and automatic recovery when YouTube rejects stream URLs (HTTP 403).
- **Quality & Controls:** Redesign quality sheet with codec labels, grouped resolutions, optional estimated sizes (also shown in Video Details), buffering stall diagnostics, and ~1–2s in-place resolution switching; touch brightness/volume gestures, seek filmstrip, SponsorBlock, DeArrow, chapters, and transcript sheets.
- **Picture-in-Picture, Background & AirPlay:** Automatic PiP on leaving the app (returning inline when reopening the app, while manually triggered PiP stays floating), screen-off background audio, lock-screen Now Playing controls, and native AirPlay route picker.
- **Continue Watching Queue Restore:** Persists the active video playlist/queue locally (including shuffle order and manual queue items) and restores it at the exact position when resuming from the Continue Watching mini card.
- **Audio-Only Videos:** Tap the headphones button (or "Listen without video" on Shorts) to open the full `AudioOnlyCard` with chapters, queue, speed, sleep timer, fine scrubbing, rewind on resume, native background SponsorBlock, and exact-timestamp return to the normal Watch video view. CarPlay automatically routes videos and Shorts into Audio-Only mode with full queue, skip, and Now Playing controls.
- **Premieres:** Displays a compact countdown fitting the 16:9 mobile player instead of an oversized error banner.

## YouTube Music & Shorts

- **Mobile Music Player:** Apple Music-inspired full-screen sheet with drag-to-dismiss, native Liquid Glass transport/menus, `Liquid` animated cover-color pool backdrop, customizable lyrics color and colored song title, synchronized lyrics (with Apple Music & Braccato styles), song gap, fade on pause, ListenBrainz similar songs, moving music video covers, per-song animated artwork picker & release search, live radio HLS playback, queue management, and equalizer sheets.
- **Shorts Viewer:** Full-bleed vertical Shorts player backed by native `AVPlayer` with Picture-in-Picture (top-bar & 3-dot menu controls, automatic PiP on leave, native looping), full iOS Lock Screen / Now Playing metadata with Previous/Next controls, automatic and on-demand Audio-Only playback (including CarPlay), single-tap mute/unmute, channel disc, inline Subscribe pill, and bottom-sheet comments and descriptions.
- **Library & Visual Parity:** Saved comments, merged playlists, custom playlist covers, playlist card color (`Artwork` / `Soft` / `Theme`), independent list/grid view for video and music playlists, unfinished videos, Home feed video autoplay, customizable watch buttons, moving docked bars, and horizontal Settings transitions.

## CarPlay, Home Screen Widgets & Siri (iOS 17+)

- **Now Playing Widget:** Displays the active video or track with 15s/30s skip for videos and track skip for music; tapping the widget opens the full player (full-screen Music player, full-screen Audio-Only player, or Watch/Shorts).
- **Quick Start Widget:** Quick-launch buttons for Subscriptions, Watch Later, Daily Mix, and Liked Songs.
- **Listen to Videos Widget:** Surfaces your unfinished video and latest subscription video for audio-only playback.
- **Siri AppIntents:** Exposes playback and quick-start actions to Siri and Shortcuts.

## Settings, Privacy & Cross-Device Sync

- **Flow Android-Style Settings:** Grouped Settings hierarchy with Spotify-style glass top bar, typo-tolerant search covering all settings and linked pages (including Sync devices), and app-level Back history.
- **App Updates:** Displays both the installed build and the latest `redshark-dev/Flow-iOS` GitHub Release in **Settings → About Flow**. Builds signed with a paid Apple Developer account support automatic TestFlight updates or direct signed OTA (`itms-services://`) installation; free Apple ID installs receive a deduplicated "New version available" notification with a direct download link.
- **New-Upload Notifications:** Notifications with thumbnail, grouped by channel; a tap opens the video, and quick actions on both iOS system notifications and the in-app Notifications sheet (swipe or long-press) let you save a video to Watch Later, add it to any existing playlist, or create a new playlist. While Flow is closed iOS decides when it may check the subscriptions, which can be hours after the chosen check frequency, and never after Flow was swiped away in the app switcher.
- **Privacy & Wellbeing:** Biometric App Lock (Face ID / Touch ID), Daily Watch Limit, Deep Flow search toggle, video card feedback controls, and on-device FlowNeuro (`Focused` / `Balanced` / `Exploratory` discovery appetite) and MusicBrain recommendations.
- **Appearance & Translation:** 18 selectable alternate App Icons, 4 loading animation styles (`Classic`, `Expressive`, `Pulse`, `Dots`), marquee scrolling text, and inline video title/comment translation (Google Translate, MyMemory, Lingva, SimplyTranslate, LibreTranslate).
- **Downloads & Backups:** Saves downloads to `Documents/Flow/{Videos,Music,Thumbnails}` (visible in the iOS Files app and exportable to Photos/Share Sheet), plays downloaded videos offline by default in native `AVPlayer` (configurable to stream online with automatic offline fallback under **Settings → Playback → Downloaded videos**, with live playback-source description and toggle in the player), shows live download progress in iOS Live Activities (Lock Screen & Dynamic Island) with a silent local notification fallback and completion/failure alerts, supports Flow backup import via iOS file picker (`file://` URL handling), and download network policies.
- **LAN Sync & Play On:** Bonjour discovery (`_flow._tcp`), native camera QR pairing, Apple Keychain storage, and cross-device playback handoff with Flow Desktop and Flow for Android.
- **Languages:** English by default, German selectable in-app (including all iOS-specific UI strings).

## Known Limits

- Sideloading with a free Apple ID expires after 7 days and uses a separate App ID for the widget extension.
- Video EQ is disabled on iOS (`MediaEqEngine`) so synced desktop EQ state cannot steal `AVAudioSession` from `AVPlayer`.
- Widgets and Siri AppIntents require iOS 17+; the main app supports iOS 15+.

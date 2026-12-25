# Features

Flow for iOS brings Flow Desktop's privacy-first YouTube and YouTube Music experience to iPhone and iPad with native iOS playback, chrome, and system integrations.

## Video Playback

- **Native AVPlayer & Codecs:** Hardware-accelerated playback with runtime H.264, VP9 (via on-the-fly WebM→fMP4 HLS remuxing), and AV1 detection, live stream support, multi-track AAC audio language switching, and automatic recovery when YouTube rejects stream URLs (HTTP 403).
- **Quality & Controls:** Redesign quality sheet with codec labels, grouped resolutions, optional estimated sizes, and ~1–2s in-place resolution switching; touch brightness/volume gestures, seek filmstrip, SponsorBlock, DeArrow, chapters, and transcript sheets.
- **Picture-in-Picture, Background & AirPlay:** Automatic PiP on leaving the app (returning inline when reopening the app, while manually triggered PiP stays floating), screen-off background audio, lock-screen Now Playing controls, and native AirPlay route picker.
- **Audio-Only Videos:** Tap the headphones button in the mini-player to listen to videos as audio-only through a slim bar, and return to video at the exact timestamp.
- **Premieres:** Displays a compact countdown fitting the 16:9 mobile player instead of an oversized error banner.

## YouTube Music & Shorts

- **Mobile Music Player:** Apple Music-inspired full-screen sheet with drag-to-dismiss, native Liquid Glass transport/menus, synchronized lyrics, queue management, and equalizer sheets.
- **Shorts Viewer:** Full-bleed vertical Shorts player with single-tap mute/unmute, synchronized audio/video start, channel disc, inline Subscribe pill, and bottom-sheet comments and descriptions.

## CarPlay, Home Screen Widgets & Siri (iOS 17+)

- **Now Playing Widget:** Displays the active video or track with 15s/30s skip for videos and track skip for music.
- **Quick Start Widget:** Quick-launch buttons for Subscriptions, Watch Later, Daily Mix, and Liked Songs.
- **Listen to Videos Widget:** Surfaces your unfinished video and latest subscription video for audio-only playback.
- **Siri AppIntents:** Exposes playback and quick-start actions to Siri and Shortcuts.

## Settings, Privacy & Cross-Device Sync

- **Flow Android-Style Settings:** Grouped Settings hierarchy with Spotify-style glass top bar, typo-tolerant search covering all settings and linked pages (including Sync devices), and app-level Back history.
- **Privacy & Wellbeing:** Biometric App Lock (Face ID / Touch ID), Daily Watch Limit, Deep Flow search toggle, video card feedback controls, and on-device FlowNeuro (`Focused` / `Balanced` / `Exploratory` discovery appetite) and MusicBrain recommendations.
- **Appearance & Translation:** 18 selectable alternate App Icons, 4 loading animation styles (`Classic`, `Expressive`, `Pulse`, `Dots`), marquee scrolling text, and inline video title/comment translation (Google Translate, MyMemory, Lingva, SimplyTranslate, LibreTranslate).
- **Downloads & Backups:** Saves downloads to `Documents/Flow/{Videos,Music,Thumbnails}` (visible in the iOS Files app and exportable to Photos/Share Sheet), supports Flow backup import via iOS file picker (`file://` URL handling), and download network policies.
- **LAN Sync & Play On:** Bonjour discovery (`_flow._tcp`), native camera QR pairing, Apple Keychain storage, and cross-device playback handoff with Flow Desktop and Flow for Android.
- **Languages:** English by default, German selectable in-app (including all iOS-specific UI strings).

## Known Limits

- Sideloading with a free Apple ID expires after 7 days and uses a separate App ID for the widget extension.
- Video EQ is disabled on iOS (`MediaEqEngine`) so synced desktop EQ state cannot steal `AVAudioSession` from `AVPlayer`.
- Widgets and Siri AppIntents require iOS 17+; the main app supports iOS 15+.

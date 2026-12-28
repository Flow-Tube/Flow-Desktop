# Architecture

Flow for iOS (`dev.redshark.flow`) is a Tauri 2 (Rust + Objective-C/Swift) and React 19 / TypeScript application structured as a standalone Hard Fork of `Flow-Tube/Flow-Desktop`.

## Build-Time Overlay Pipeline

Rather than scattering ad-hoc edits across hundreds of shared Flow Desktop files, iOS integrations are split into two layers:

1. **Dedicated iOS source files** checked into Git:
   - Rust backend modules: `src-tauri/src/ios_*.rs` and `src-tauri/src/ios_glass/`.
   - Native Apple bridges: `src-tauri/ios/*.{h,m,swift}` and widget extension sources in `src-tauri/ios/widget/`.
   - Frontend modules: `src/components/iosSettings/`, `src/lib/adaptive/`, `src/lib/native*.ts`, `src/lib/ios*.ts`, mobile player/watch/music/shorts components, and `ios-strings/{en,de,de-shared}.json`.
2. **Exact-text patch scripts** (`ios-*.py`) applied in deterministic order by `scripts/ios_apply_port.sh` during builds and inside `./check` (on a temporary copy so the working tree stays clean). Required edits fail loudly on mismatch; cosmetic edits print a `SKIPPED` warning.

## Native Playback & Media Stack

- **AVPlayer behind WKWebView (`ios_player.rs`, `FlowPlayback.m`, `nativePlayer.ts`, `nativeVideoFacade.ts`):** Native `AVPlayer` renders behind a transparent cutout of `#flow-player-root` (`cutOutUnder` diff-based clip paths) while React keeps controls, subtitles, chapters, and SponsorBlock synced via the video facade.
- **HLS & VP9 Remuxing (`ios_hls.rs`, `ios_vp9.rs`):** Plays YouTube HLS playlists directly, synthesizes local master/media playlists for adaptive H.264/AAC/AV1 streams, and remuxes WebM VP9 streams into fragmented MP4 HLS segments on the fly via the loopback streaming proxy.
- **Codec Detection (`ios_device.rs`, `FlowDevice.m`, `nativeCodecs.ts`):** Queries Apple `VideoToolbox` at runtime for hardware H.264, VP9, and AV1 support.
- **403 Recovery (`ios_links.rs`, `nativeRecovery.ts`):** Reports AVPlayer HTTP 403 refusals back to Innertube visitor/client bookkeeping so failed URLs are refreshed at the same playback position.
- **Audio Session & Background Rules:** Video playback manages `AVAudioSession` (playback category, `MPNowPlayingInfoCenter`, `MPRemoteCommandCenter`, PiP). Music playback leaves WebKit's audio session untouched so WebKit audio is never interrupted on physical iPhones.

## Native Chrome, CarPlay & Widgets

- **Liquid Glass Chrome (`src-tauri/src/ios_glass/`, `FlowPlayerGlass.m`, `FlowMenusGlass.m`):** Draws iOS 26+ `UIGlassEffect` / `UIGlassContainerEffect` tab bar, top bar, search bar, music mini-player, and native UIKit menus/sheets over page-positioned placeholders, with blur/UIKit fallbacks on iOS 15–18.
- **CarPlay, Widgets & Siri (`ios_carplay.rs`, `FlowCarPlayBridge.m`, `FlowAppIntents.swift`, `widget/`):** `scripts/ios_carplay_xcode.py` injects `FlowWidgetExtension.appex` into the generated Xcode project and resolves the dynamic App Group from the provisioning profile (since AltStore and iLoader rewrite group identifiers).
- **LAN Sync & Bonjour (`ios_bonjour.rs`, `FlowBonjour.m`, `ios_camera.rs`, `FlowCamera.m`):** Uses Apple `NWBrowser`/`NWListener` for `_flow._tcp` discovery (restarting on app resume), Apple Keychain for sync secrets (shut while the phone is locked, so a refused read is tried again on unlock and on becoming active), and native `AVCaptureSession` for QR pairing.
- **Notifications (`ios_notifications.rs`, `FlowNotifications.m`, `iosNotifications.ts`):** New uploads are posted by Flow's own bridge. It also replaces the `UNUserNotificationCenter` delegate of `tauri-plugin-notification`, which crashes on notifications it did not post since launch. A tapped video id is kept in Rust until the page takes it, so a tap can also start the app.
- **Background check (`ios_refresh.rs`, `FlowRefresh.m`):** A `BGAppRefreshTask` runs the shared subscription check and checks `redshark-dev/Flow-iOS` releases for updates. The handler is registered in `+load`, since iOS throws after the launch. Each group of channels is announced as soon as it is read, because iOS can stop the app after about 30 seconds.
- **App updates (`ios_updates.rs`, `iosUpdates.ts`, `IosUpdatesCard.tsx`):** Inspects the receipt and `embedded.mobileprovision` lifetime (>30 days = paid Apple Developer account vs. 7-day free Apple ID) via `FlowDevice.m`, compares `FlowBuildTag`/`FlowBuildCommit` against `redshark-dev/Flow-iOS/releases/latest`, exposes `itms-services://` OTA installs when a signed `manifest.plist` asset is present, and posts deduplicated update alerts whose tap opens **Settings → About Flow**.

## Build & Verification Boundaries

- **Linux CI (`./check` / `ci.yml`):** Validates Python AST syntax across all `ios-*.py` and `scripts/ios_*.py`, release version consistency, dry-run `scripts/ios_apply_port.sh` in a temporary copy, full `vitest` suite, and `tsc && vite build`.
- **macOS Builds (`scripts/ios_local_build.sh` / `ios.yml`):** Runs `tauri ios init`, merges `Info.ios.plist`, generates alternate app icons (`scripts/ios_app_icons.py`), injects the widget target (`scripts/ios_carplay_xcode.py`), compiles `aarch64-apple-ios` with `--remap-path-prefix` + symbol stripping (keeping builder paths out of binaries), and packages unsigned `out/Flow-iOS.ipa`.

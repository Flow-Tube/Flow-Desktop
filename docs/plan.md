# Plan

## Goal

Build **Flow for iOS** — a privacy-first, native-feeling YouTube and YouTube Music client for iPhone and iPad with native hardware-accelerated playback, iOS Liquid Glass chrome, CarPlay & Home Screen widgets, local on-device recommendations (FlowNeuro & MusicBrain), and seamless P2P sync/handoff across Flow apps.

## Completed Milestones

- [x] Bootstrap iOS port from `Enumave/FlowiOS` on top of `Flow-Tube/Flow-Desktop` with reproducible unsigned IPA builds (`v0.1.0-beta4-ios.20261219`)
- [x] Native `AVPlayer` HLS playback, live streams, multi-track audio switching, lock-screen Now Playing, and background audio
- [x] Native iOS 26+ Liquid Glass chrome (tab bar, top bar, search pill, music mini-player, native menus/sheets) and YouTube-style Shorts viewer
- [x] Native H.264 / VP9 (WebM→fMP4 HLS remuxer) / AV1 codec detection, redesigned Quality menu, and Flow Android Settings hierarchy + Phase 2 settings (#1, #2, #3, #4, #5, #6)
- [x] Reliable lasting playback, HTTP 403 recovery, Bonjour LAN discovery, native QR scanner, AirPlay picker, and mobile watch sheets (#7–#18, #19, #20, #21–#26)
- [x] CarPlay & Home Screen widgets, audio-only video playback, and Siri AppIntents (#27)
- [x] Automatic Picture-in-Picture return on app reopen and single-swipe home gesture (#28)
- [x] Reproducible dev shell (`flake.nix`), `./check`, CI (`ci.yml`, `pr-size.yml`), and Hard Fork workflow setup (#29)
- [x] Daily upstream watcher for `Enumave/FlowiOS` and `Flow-Tube/Flow-Desktop` (#30)
- [x] Full Flow for Android feature parity — listening controls, library enhancements, music player look & per-song animated artwork, live radio, diagnostics & quality sizes, playlist card colour & view modes, and Settings hierarchy (#45, #48, #49, #50, #51, #52)

## Upcoming Milestones

- [ ] **First stable release** — stabilize playback, UI polish, and release pipeline to ship the first stable Flow for iOS release
- [ ] **Apple CarPlay improvements** — expand, polish, and thoroughly test Apple CarPlay features (browsing, playback controls, and reliability in CarPlay)
- [x] **Partial / clip video downloads** — allow downloading only selected timestamp ranges/segments of a video instead of the entire video (#70, #71, #72, #73)
- [ ] **Seamless cross-device control** — smooth, well-tested control and handoff across Flow iOS, Flow Desktop, and Flow for Android (Play On, remote transport, and sync reliability)
- [ ] **Near-instant new-upload push notifications** — notify the user on iOS as soon as possible after a subscribed YouTube channel uploads a new video (#57)
  - [x] Working notifications: permission, thumbnail, a tap opens the video (#58)
  - [x] Check subscriptions in the background with `BGAppRefreshTask`, also with a free Apple ID (#59)
  - [ ] Receive Apple push, needs a paid Apple Developer account (#60)
  - [ ] Push server from YouTube WebSub to Apple push (#61)
- [ ] **Automatic iOS updates & release notifications** — update automatically with a paid Apple Developer account (TestFlight / signed OTA), or notify on new releases and show the latest version in Settings → About Flow on free Apple IDs (#95)
  - [x] Detect signing mode, embed build tag, check `redshark-dev/Flow-iOS` GitHub Releases, and support update notifications (#96)
  - [x] Show latest version and update controls in Settings → About Flow and run automatic startup/periodic checks (#97)
  - [x] Embed build tags and add optional paid Apple Developer OTA/TestFlight signing to `.github/workflows/ios.yml` (#98)
  - [ ] Configure paid Apple Developer secrets and verify automatic OTA/TestFlight install on a device (#99)
- [ ] **AltStore Classic source** *(later)* — set unique per-release iOS version/build numbers, generate and host `source.json` in the weekly release workflow, add the source URL + badge/QR to `README.md`, and verify on a real device (#41)

<!-- Check off items automatically in the PR that completes them: - [x] Item (#12) -->

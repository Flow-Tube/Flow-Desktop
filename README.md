# Flow for iOS

Privacy-first YouTube and YouTube Music client for iOS with native playback, Liquid Glass UI, CarPlay, widgets, and local recommendations.

[![CI](https://github.com/redshark-dev/Flow-iOS/actions/workflows/ci.yml/badge.svg)](https://github.com/redshark-dev/Flow-iOS/actions/workflows/ci.yml)
[![iOS Build](https://github.com/redshark-dev/Flow-iOS/actions/workflows/ios.yml/badge.svg)](https://github.com/redshark-dev/Flow-iOS/actions/workflows/ios.yml)
[![License](https://img.shields.io/github/license/redshark-dev/Flow-iOS)](LICENSE)

[Features](#features) · [Getting Started](#getting-started) · [Development](#development) · [Documentation](#documentation) · [Upstream & Credits](#upstream--credits) · [License](#license)

## Features

- **Native iOS Playback:** Hardware-accelerated `AVPlayer` with HLS, native H.264/VP9 (WebM→fMP4 remuxer)/AV1 detection, live streams, multi-track audio switching, lock-screen Now Playing, automatic Picture-in-Picture, AirPlay, and audio-only video playback.
- **Native Liquid Glass Chrome:** iOS 26+ Liquid Glass floating tab bar, top bar, search pill, music mini-player, and native menus/sheets with graceful iOS 15–18 fallbacks.
- **YouTube Music & Shorts:** Apple Music-inspired mobile player with synchronized lyrics, queue, and equalizer controls, plus a full-bleed YouTube-style Shorts viewer.
- **CarPlay, Widgets & Siri:** Home Screen, StandBy, and CarPlay widgets (Now Playing, Quick Start, Listen to Videos) backed by Siri AppIntents.
- **Privacy & Local Recommendations:** No Google account, no analytics SDK, SQLite local storage, on-device FlowNeuro and MusicBrain engines, SponsorBlock, DeArrow, Return YouTube Dislike, biometric App Lock, and P2P LAN Sync / Play On with Flow Desktop and Flow for Android.
- **English & German:** English by default, switchable to German in the app (including all iOS-specific settings and labels).

See [docs/features.md](docs/features.md) for the full feature overview and [docs/plan.md](docs/plan.md) for the roadmap.

## Getting Started

1. Download the latest unsigned IPA: [Flow-iOS.ipa](https://github.com/redshark-dev/Flow-iOS/releases/latest/download/Flow-iOS.ipa).
2. Sign and install it on your iPhone or iPad with **iLoader**, **AltStore**, or **SideStore** (requires iOS 15+; widgets and Siri intents require iOS 17+; Liquid Glass chrome uses iOS 26+ APIs with fallback on older versions).
3. With a free Apple ID the signature lasts 7 days — refresh or install the weekly Sunday build.

## Development

Requirements: [Nix](https://nixos.org/) (for `./check`), plus macOS + Xcode + Rust `aarch64-apple-ios` target for building the IPA.

```sh
nix develop
./check
```

Build on macOS (run on a clean checkout or copy — the build script applies `ios-*.py` in place):

```sh
scripts/ios_local_build.sh device      # unsigned out/Flow-iOS.ipa
scripts/ios_local_build.sh simulator   # Flow.app for iOS Simulator
```

Preview the phone and tablet layout in a browser (also in a copy). Pages that need the Rust backend stay empty there:

```sh
scripts/ios_apply_port.sh
pnpm install && pnpm dev               # http://localhost:1420/?adaptive=1
```

## Documentation

- [Plan & Roadmap](docs/plan.md)
- [Features](docs/features.md)
- [Architecture](docs/architecture.md)
- [UI Design Rules](docs/design.md)
- [Changelog](CHANGELOG.md)
- [iOS Build & Port Notes](IOS.md)

## Upstream & Credits

Flow for iOS is a standalone **Hard Fork** of [Flow-Tube/Flow-Desktop](https://github.com/Flow-Tube/Flow-Desktop), built on the original iOS port by [Enumave/FlowiOS](https://github.com/Enumave/FlowiOS). Upstream changes are reviewed via our daily watcher and ported deliberately.

## License

Licensed under the [GNU General Public License v3.0](LICENSE). Copyright © 2025–2026 A-EDev and contributors.

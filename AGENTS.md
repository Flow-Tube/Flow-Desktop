# Flow for iOS

Privacy-first YouTube and YouTube Music client for iOS (`dev.redshark.flow`), built with **Tauri 2 (Rust + Objective-C/Swift native bridges) + React 19 / TypeScript**.

Flow for iOS is a standalone **Hard Fork** of `Flow-Tube/Flow-Desktop` (originally bootstrapped from `Enumave/FlowiOS`). Upstream changes are tracked by `.github/workflows/upstream-watch.yml` and brought in deliberately via PRs rather than auto-merged.

## Repository layout

- `src/` — React 19 / TypeScript frontend (`components/iosSettings/`, `lib/adaptive/`, `lib/native*.ts`, `lib/ios*.ts`, `store/`).
- `src-tauri/src/` — Rust backend; iOS-specific modules live in `ios_*.rs` and `ios_glass/`.
- `src-tauri/ios/` — Objective-C and Swift bridges (`FlowPlayback`, `FlowPlayerGlass`, `FlowMenusGlass`, `FlowDevice`, `FlowCamera`, `FlowBonjour`, `FlowCarPlayBridge`, `FlowAppIntents`, and `widget/`).
- `ios-*.py` & `scripts/ios_apply_port.sh` — build-time exact-text patch pipeline that wires iOS behavior into shared Flow Desktop source files. Edit the matching `ios-*.py` script instead of patching shared code in an incompatible way.
- `ios-strings/` — iOS-only English (`en.json`) and German (`de.json`, `de-shared.json`, and `de-fixes.json`, which corrects upstream's own German) localization strings.
- `scripts/ios_local_build.sh` — macOS build script for `device` (unsigned `out/Flow-iOS.ipa`) and `simulator` (`Flow.app`).
- `scripts/upstream_watch.py` — daily watcher that opens/updates review issues when `Enumave/FlowiOS` or `Flow-Tube/Flow-Desktop` gain new commits.

## Commands

```sh
nix develop -c ./check                 # Python AST check, version check, dry-run ios_apply_port.sh, vitest + tsc/vite build
scripts/ios_local_build.sh simulator   # macOS: build Flow.app for iOS Simulator (run on a copy)
scripts/ios_local_build.sh device      # macOS: build unsigned out/Flow-iOS.ipa (run on a copy)
```

Run `cargo` commands from inside `src-tauri/` (requires `.cargo/config.toml`'s `reqwest_unstable` rustflag). Use `pnpm` (never `npm` or `yarn`).

## Project-specific rules

- **Upstream-sync PRs:** The `large-ok` label is **pre-approved** for upstream-sync PRs from `Flow-Tube/Flow-Desktop` or `Enumave/FlowiOS` — no extra user confirmation is required for `large-ok` on those PRs.
- **Database migrations:** Never edit or renumber existing files in `src-tauri/migrations/`; schema changes must be additive in a new numbered migration.
- **Release version:** Never bump the app version in `package.json`, `src-tauri/tauri.conf.json`, or `src-tauri/Cargo.toml` unless explicitly asked (`pnpm verify:version` requires all three to match).
- **Secrets:** Never log poTokens, BotGuard integrity tokens, sync pairing/encryption keys, or auth material.
- **Recommendation isolation:** `FlowNeuro` (video) and `MusicBrain` (music) share `watch_history` via `is_music`; never let music rows leak into video recall/seed paths.
- **CRDT sync:** Any change under `src-tauri/src/sync/` must preserve deterministic merge behavior covered by `src-tauri/tests/sync_*.rs`.

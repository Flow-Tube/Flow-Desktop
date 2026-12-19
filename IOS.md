# Flow for iOS

This repository is Flow Desktop ([Flow-Tube/Flow-Desktop](https://github.com/Flow-Tube/Flow-Desktop)) with an iOS port on top, built into an unsigned IPA every Sunday.

**Install:** download [Flow-iOS.ipa](https://github.com/redshark-dev/Flow-iOS/releases/latest/download/Flow-iOS.ipa) and sign it on your device with iLoader, AltStore or SideStore. With a free Apple ID the signature lasts 7 days, so install the new build each week.

**Testing on a device:** [docs/ios-testing.md](docs/ios-testing.md) walks through installing, the test list and collecting logs. Results go to [docs/ios-test-results.md](docs/ios-test-results.md).

## How it is put together

- `main` is upstream's `main` plus files that only this repository has. No upstream file is edited in git, so syncing with upstream never conflicts.
- Every change to an upstream file is made at build time by the `ios-*.py` scripts, in the order `.github/workflows/ios.yml` runs them. Each edit is an exact-text replacement and stops the build with the file and snippet named when upstream changed that place. Fix the snippet in the script, not the upstream file.
- The iOS-only sources (`src-tauri/src/ios_*.rs`, `src/lib/adaptive/`, `src/lib/native*.ts`, and the others the port added) are new files.
- The weekly workflow merges upstream's newest `main` inside the runner before building, so every release is the current Flow. The repository itself is synced by hand (`git fetch upstream && git merge upstream/main`), because the workflow token may not push upstream's workflow changes.

## Credits

The iOS port (patch scripts, native player, adaptive layouts, build workflow) comes from [Enumave/FlowiOS](https://github.com/Enumave/FlowiOS). Like Flow Desktop it is licensed under the GPL-3.0.

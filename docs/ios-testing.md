# Testing Flow iOS on an iPhone

This guide is for the agent working in the T3 Code project **Flow-iOS** on the owner's NixOS laptop, together with the owner, who holds the iPhone. It says how to get a build onto the phone, what to test, how to collect evidence, where to write the results and how to fix what breaks.

Two roles:

- **Agent:** downloads builds, checks the phone over USB, collects logs and crash reports, writes the results, fixes the port, starts new builds.
- **Owner:** does everything that needs a finger on the phone or an Apple ID: signing in to iLoader, trusting the profile, tapping through the tests. Never ask for the Apple ID password in chat. It is typed into iLoader only.

Rules for this project:

- `main` is upstream Flow Desktop plus files only this repository has. **Never edit an upstream file in git.** Every change to one goes into an `ios-*.py` script (see [IOS.md](../IOS.md)).
- Pushing to `main` is allowed. Do not use the gam-* skills in this project (owner's decision).
- `sudo` does not work in the agent's shell. When a step needs it, give the owner the command to type.

## 1. Get the build

The newest release is always at:

```sh
mkdir -p ~/Downloads/flow-ios && cd ~/Downloads/flow-ios
gh release download -R redshark-dev/Flow-iOS --pattern Flow-iOS.ipa --clobber
gh release list -R redshark-dev/Flow-iOS --limit 3   # which build this is
```

To test a fix before it is released, build it without publishing and take the artifact:

```sh
gh workflow run ios.yml -R redshark-dev/Flow-iOS -f release=false
gh run list -R redshark-dev/Flow-iOS --workflow ios.yml --limit 1      # run id
gh run download <run-id> -R redshark-dev/Flow-iOS -n Flow-iOS -D ~/Downloads/flow-ios
```

A build takes about 40 minutes. Check the IPA before installing it (bundle id `dev.redshark.flow`, iPhone and iPad, iOS 15 or later):

```sh
python3 -I -c "import zipfile,plistlib; z=zipfile.ZipFile('Flow-iOS.ipa'); p=plistlib.loads(z.read([n for n in z.namelist() if n.endswith('.app/Info.plist')][0])); print({k:p.get(k) for k in ['CFBundleIdentifier','CFBundleShortVersionString','MinimumOSVersion','UIDeviceFamily']})"
```

## 2. Install it (owner)

iLoader is installed through the owner's dotfiles (`iloader.nix`) and opens by itself when the iPhone is plugged in.

1. Plug the iPhone in with USB, unlock it and tap **Trust** if it asks.
2. In iLoader: sign in with the Apple ID, pick `~/Downloads/flow-ios/Flow-iOS.ipa`, install.
3. On the iPhone, the first time only:
   - Settings → General → **VPN & Device Management** → trust the Apple ID.
   - iOS 16 or later: Settings → Privacy & Security → **Developer Mode** on, then restart.

With a free Apple ID the signature lasts 7 days, at most 3 sideloaded apps can be active, and at most 10 app IDs can be created per week. Reinstalling the same app does not use a new app ID.

If iLoader hangs at "Loading devices", usbmuxd got stuck. The owner restarts it with `sudo systemctl restart usbmuxd`.

## 3. Check the phone from the laptop (agent)

The libimobiledevice tools are not installed system-wide. Run them through nix:

```sh
nix shell nixpkgs#libimobiledevice -c idevice_id -l        # the phone's UDID: connected and paired
nix shell nixpkgs#libimobiledevice -c ideviceinfo -k ProductVersion
nix shell nixpkgs#ideviceinstaller -c ideviceinstaller list | grep -i flow   # installed? (older versions: -l)
```

iLoader may change the bundle id when it signs (for example by adding a team suffix). Use the id the last command prints wherever this guide says `dev.redshark.flow`.

## 4. What to test

Test in this order. Earlier tests block later ones. Note the build tag, the iPhone model and the iOS version first.

| ID | Area | Steps (owner) | Expected |
| --- | --- | --- | --- |
| T1 | Start | Open Flow from the home screen | The app opens within a few seconds. No white screen, no crash. Content sits clear of the notch and the home indicator. |
| T2 | Home feed | Wait on Home, scroll | Video cards load with thumbnails. Bottom bar for the main places, no desktop side rail. |
| T3 | Search | Search for "linus tech tips" | Results appear. Tapping one opens the watch page. |
| T4 | Playback | Play a normal video | Picture and sound start within about 5 s. Seeking with the bar works. Quality can be changed. |
| T5 | Fullscreen | Rotate to landscape, use the fullscreen button | Video fills the screen. The status bar and home indicator hide. Back to portrait works. |
| T6 | Gestures | Drag sideways on the video, double-tap left and right, swipe up and down on the left and right halves in fullscreen, swipe the player down | Scrub with a time read-out, seek by the set interval, brightness on the left and volume on the right, the player shrinks to the mini player. |
| T7 | Mini player and PiP | Leave the watch page while playing, then go to the home screen | The mini player keeps playing and sits in a corner. Picture in Picture starts when leaving the app (if the setting allows). |
| T8 | Background audio | Lock the phone while a video plays | Sound continues. Lock screen controls show the title and pause and play work. |
| T9 | Music | Open Music, play a song | Plays, continues in the background, next and previous work. |
| T10 | Shorts | Open Shorts, swipe through a few | Each short plays, swiping is smooth. |
| T11 | Library import | Import `flow_master_backup.zip` (see below) in Settings → Data & Backup | Subscriptions (101), Watch Later (156) and history appear. |
| T12 | Restart | Close Flow from the app switcher, open it again | Settings, library and the logged history are still there. |
| T13 | iPad | If an iPad is available, repeat T1 to T6 on it | Wider layout, the watch page splits only in landscape. |
| T14 | Device sync | Settings → Sync → join the laptop's group | **Expected to fail** on iOS: finding devices uses multicast, which needs an Apple entitlement. Record what happens. Sync for the iPhone will come through the flow-sync server. |
| T15 | Downloads | Download a video, play it offline (flight mode) | The download finishes and plays without network. |

Getting the backup onto the phone (T11): the owner's backup is `~/Documents/Flow/backup/flow_master_backup.zip` on the laptop. Send it with KDE Connect (share to the iPhone), or serve it on the home network for one download and stop the server right after:

```sh
cd ~/Documents/Flow/backup && python3 -m http.server 8765 --bind 0.0.0.0
# owner opens http://<laptop-ip>:8765/flow_master_backup.zip in Safari, saves to Files; then Ctrl+C
```

The laptop firewall may block port 8765. Then use KDE Connect. Do not commit the backup anywhere: it holds the owner's history.

## 5. Collect evidence (agent)

For every failed test collect what applies:

- **Flow's own log:** in the app, Settings → **Diagnostics & logs** → **Copy logs**. The owner pastes it into a note on the laptop (KDE Connect syncs the clipboard). Do not use **Report on GitHub** there: it opens an issue at upstream Flow-Tube, which does not support this port.
- **System log while reproducing:** start this before the owner repeats the step, stop it with Ctrl+C afterwards:

  ```sh
  nix shell nixpkgs#libimobiledevice -c idevicesyslog -p Flow > /tmp/flow-ios-syslog.txt
  ```

  If `-p` is unknown in that version, use `-m Flow`.
- **Crash reports** after a crash:

  ```sh
  mkdir -p /tmp/flow-ios-crashes && nix shell nixpkgs#libimobiledevice -c idevicecrashreport -e -k /tmp/flow-ios-crashes && ls /tmp/flow-ios-crashes | grep -i flow
  ```

- **Screenshots** of layout problems: the owner takes them on the phone and sends them with KDE Connect.

Never put Apple ID data, pairing records or the owner's history into the repository or a chat message. Mask video titles from the history in logs before quoting them in results.

## 6. Write down the results

Add one section per test session at the top of [ios-test-results.md](ios-test-results.md) using the template there. Then commit and push to `main`. Quote only the log lines that explain a failure, never whole logs.

## 7. Fix what breaks

Where things live:

| What | Where |
| --- | --- |
| Rust changes so the backend compiles and behaves on iOS | `ios-port.py`, the new files `src-tauri/src/ios_chrome.rs` and `ios_player.rs` |
| Layout, touch and player behaviour | `ios-ui.py`, `ios-adaptive.py`, the other `ios-*.py`, the new files under `src/lib/adaptive/`, `src/lib/native*.ts` and `src/components/*/Adaptive*.tsx` |
| Edits the port needs in `Cargo.toml`, `App.css`, `GlobalVideoPlayer.tsx` | `ios-shared-edits.py` |
| iOS app settings (bundle id, background audio, local network) | `src-tauri/tauri.ios.conf.json`, `src-tauri/Info.ios.plist` |
| The build itself | `.github/workflows/ios.yml` |

Check a change locally before spending a 40-minute build on it:

```sh
cd ~/Projects/Flow-iOS
git worktree add --detach /tmp/flow-ios-check HEAD && cd /tmp/flow-ios-check
for s in ios-shared-edits.py ios-port.py ios-ui.py ios-adaptive.py ios-mini-player.py ios-mini-player-size.py \
         ios-mini-controls.py ios-sheet-fade.py ios-immersive.py ios-no-sideways-scroll.py ios-home-cards.py ios-watch-layout.py; do
  python3 -I "$s" > /dev/null || { echo "FAILED: $s"; break; }
done
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
nix shell nixpkgs#nodejs_24 -c bash -c 'corepack pnpm install --frozen-lockfile && corepack pnpm exec tsc && corepack pnpm exec vite build'
cd ~/Projects/Flow-iOS && git worktree remove --force /tmp/flow-ios-check
```

A script that stops with "expected 1 match, found 0" means upstream changed that place. Look at the current upstream file and update the snippet in the script. The Rust side for iOS only compiles on macOS, so Rust errors show up in the workflow log (step **Show compile errors**). Then push and test with a build as in section 1.

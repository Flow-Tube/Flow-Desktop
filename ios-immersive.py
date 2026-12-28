#!/usr/bin/env python3
"""Hide the iPad's home indicator (the white bar at the bottom) and status bar during fullscreen video,
and give the fullscreen brightness and volume swipes their native side.

Run from the repository root after ios-port.py, ios-ui.py and ios-adaptive.py. The native part is
src-tauri/src/ios_chrome.rs and the frontend part is src/lib/immersiveChrome.ts; this only wires the
Rust side into the iOS build. The status bar is hidden with the application-level call, which needs
the plist's view-controller-based status bar appearance to stay off (ios-ui.py sets that). Like the
other scripts it stops with an error if a snippet is not found. To drop the feature, remove this
script's step from the workflow: nothing else depends on it.
"""
import sys


def replace(rel, old, new):
    with open(rel, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != 1:
        sys.exit(f"ios-immersive: {rel}: expected 1 match, found {found} for:\n{old}")
    with open(rel, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {rel}")


replace(
    "src-tauri/src/lib.rs",
    "#[cfg(mobile)]\nmod mobile_compat;\n",
    '#[cfg(mobile)]\nmod mobile_compat;\n#[cfg(target_os = "ios")]\nmod ios_chrome;\n'
    '#[cfg(target_os = "ios")]\nmod ios_player;\n'
    '#[cfg(target_os = "ios")]\nmod ios_camera;\n',
)
replace(
    "src-tauri/src/lib.rs",
    "        .invoke_handler(tauri::generate_handler![\n",
    "        .invoke_handler(tauri::generate_handler![\n"
    "            ios_chrome::set_immersive,\n"
    "            ios_chrome::set_preferred_orientation,\n"
    "            ios_chrome::begin_screen_levels,\n"
    "            ios_chrome::end_screen_levels,\n"
    "            ios_chrome::set_screen_brightness,\n"
    "            ios_chrome::set_system_volume,\n"
    "            ios_chrome::configure_audio_session,\n"
    "            ios_chrome::register_auto_pip,\n"
    "            ios_chrome::show_airplay_picker,\n"
    "            ios_chrome::share_link_ios,\n"
    "            ios_camera::ios_scan_qr_code,\n"
    "            ios_player::native_player_open,\n"
    "            ios_player::native_player_set_frame,\n"
    "            ios_player::native_player_state,\n"
    "            ios_player::native_player_play,\n"
    "            ios_player::native_player_pause,\n"
    "            ios_player::native_player_yield_remote,\n"
    "            ios_player::native_player_seek,\n"
    "            ios_player::native_player_set_rate,\n"
    "            ios_player::native_player_set_volume,\n"
    "            ios_player::native_player_set_max_size,\n"
    "            ios_player::native_player_select_audio_track,\n"
    "            ios_player::native_player_sample_frame,\n"
    "            ios_player::native_player_close,\n"
)
replace(
    "src-tauri/Cargo.toml",
    'apple-native-keyring-store = { version = "1", features = ["protected"] }\n',
    'apple-native-keyring-store = { version = "1", features = ["protected"] }\n'
    "# The home indicator preference (src/ios_chrome.rs). Already in the tree through tauri.\n"
    'objc2 = "0.6"\n',
)

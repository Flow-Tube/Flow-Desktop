#!/usr/bin/env python3
"""Make Flow Desktop's Rust code compile for iOS.

Run from the repository root, before `tauri ios build`. Every edit is an exact-text
replacement and the script stops with an error if a snippet is not found, so a changed
upstream file shows up as a clear failure instead of a silent miss.
"""
import os
import sys

SRC = "src-tauri/src"


def path(rel):
    return os.path.join(SRC, rel)


def read(rel):
    with open(path(rel), encoding="utf-8") as f:
        return f.read()


def write(rel, text):
    with open(path(rel), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def replace(rel, old, new, count=1):
    text = read(rel)
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-port: {rel}: expected {count} match(es), found {found} for:\n{old}")
    write(rel, text.replace(old, new))
    print(f"patched {rel}")


# ---------------------------------------------------------------------------
# New file: stand-ins for window calls that only exist on desktop.
# ---------------------------------------------------------------------------
write(
    "mobile_compat.rs",
    r'''//! iOS stand-ins for window calls that Tauri only provides on desktop. They do nothing, which
//! is right for an iPad: there is no taskbar, minimizing or always-on-top. Inherent methods win
//! over trait methods, so desktop builds never use these.
#![allow(dead_code, unused_imports)]

use tauri::{Manager, Runtime, WebviewWindow, WebviewWindowBuilder};

#[derive(Debug, Clone, Copy)]
pub enum ProgressBarStatus {
    None,
    Normal,
    Indeterminate,
    Paused,
    Error,
}

#[derive(Debug, Clone, Default)]
pub struct ProgressBarState {
    pub status: Option<ProgressBarStatus>,
    pub progress: Option<u64>,
}

pub trait WindowCompat {
    fn unminimize(&self) -> tauri::Result<()>;
    fn set_always_on_top(&self, on_top: bool) -> tauri::Result<()>;
}

impl<R: Runtime> WindowCompat for WebviewWindow<R> {
    fn unminimize(&self) -> tauri::Result<()> {
        Ok(())
    }

    fn set_always_on_top(&self, _on_top: bool) -> tauri::Result<()> {
        Ok(())
    }
}

pub trait BuilderCompat: Sized {
    fn skip_taskbar(self, _v: bool) -> Self { self }
    fn maximizable(self, _v: bool) -> Self { self }
    fn minimizable(self, _v: bool) -> Self { self }
    fn closable(self, _v: bool) -> Self { self }
    fn focused(self, _v: bool) -> Self { self }
    fn decorations(self, _v: bool) -> Self { self }
    fn always_on_top(self, _v: bool) -> Self { self }
    fn always_on_bottom(self, _v: bool) -> Self { self }
    fn shadow(self, _v: bool) -> Self { self }
    fn content_protected(self, _v: bool) -> Self { self }
    fn general_autofill_enabled(self, _v: bool) -> Self { self }
    fn maximized(self, _v: bool) -> Self { self }
    fn fullscreen(self, _v: bool) -> Self { self }
}

impl<'a, R: Runtime, M: Manager<R>> BuilderCompat for WebviewWindowBuilder<'a, R, M> {}
''',
)

# ---------------------------------------------------------------------------
# New file: the tray does not exist on iOS.
# ---------------------------------------------------------------------------
write(
    "services/music_tray_mobile.rs",
    r'''//! iOS has no system tray, so this keeps the same names and does nothing.
#![allow(dead_code)]

use tauri::AppHandle;

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayLabels {
    pub play: String,
    pub pause: String,
    pub previous: String,
    pub next: String,
    pub show: String,
    pub continue_watching: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayUpdate {
    pub now_playing: String,
    pub has_track: bool,
    pub playing: bool,
    pub continue_watching: Option<String>,
    pub labels: TrayLabels,
}

#[derive(Default)]
pub struct MusicTray;

impl MusicTray {
    pub fn supported() -> bool {
        false
    }

    pub fn update(&self, _app: &AppHandle, _window: &str, _update: TrayUpdate) -> tauri::Result<()> {
        Ok(())
    }

    pub fn show_latest(&self, _app: &AppHandle) -> tauri::Result<()> {
        Ok(())
    }

    pub fn hide(&self, _app: &AppHandle) -> tauri::Result<()> {
        Ok(())
    }
}
''',
)

# ---------------------------------------------------------------------------
# services/mod.rs: pick the tray implementation per platform.
# ---------------------------------------------------------------------------
replace(
    "services/mod.rs",
    "pub mod music_tray;\n",
    '#[cfg(desktop)]\npub mod music_tray;\n'
    '#[cfg(mobile)]\n#[path = "music_tray_mobile.rs"]\npub mod music_tray;\n',
)

# ---------------------------------------------------------------------------
# lib.rs: register the compat module and bring it into scope.
# ---------------------------------------------------------------------------
replace(
    "lib.rs",
    "pub mod models;\n",
    "#[cfg(mobile)]\nmod mobile_compat;\npub mod models;\n",
)
replace(
    "lib.rs",
    "use std::sync::Arc;\nuse tauri::Manager;\n",
    "use std::sync::Arc;\n#[cfg(mobile)]\n#[allow(unused_imports)]\nuse mobile_compat::{BuilderCompat, WindowCompat};\nuse tauri::Manager;\n",
)

# ---------------------------------------------------------------------------
# Files that call unminimize / always-on-top / skip_taskbar / maximizable.
# ---------------------------------------------------------------------------
COMPAT_USE = (
    "#[cfg(mobile)]\n#[allow(unused_imports)]\n"
    "use crate::mobile_compat::{BuilderCompat, WindowCompat};\n"
)

replace("commands/pip.rs", "use crate::errors::{AppError, ErrorResponse};\n",
        COMPAT_USE + "use crate::errors::{AppError, ErrorResponse};\n")
replace("bridge/mod.rs", "use crate::security::validation::{validate_playlist_id, validate_video_id};\n",
        COMPAT_USE + "use crate::security::validation::{validate_playlist_id, validate_video_id};\n")
replace("services/shell_pages.rs", "use crate::security::validation::is_openable_link;\n",
        COMPAT_USE + "use crate::security::validation::is_openable_link;\n")
replace("api/innertube/core/hidden_webview.rs", "use tracing::{debug, warn};\n",
        "use tracing::{debug, warn};\n\n" + COMPAT_USE)
replace("api/innertube/core/page_token/minter.rs", "use tracing::warn;\n",
        "use tracing::warn;\n\n" + COMPAT_USE)
replace(
    "api/innertube/core/page_token/minter.rs",
    "pub fn can_open() -> bool {\n    app_handle().is_some() && !CLOSING.load(Ordering::SeqCst)\n}\n",
    "pub fn can_open() -> bool {\n"
    "    #[cfg(target_os = \"ios\")]\n"
    "    {\n"
    "        return false;\n"
    "    }\n"
    "    #[cfg(not(target_os = \"ios\"))]\n"
    "    {\n"
    "        app_handle().is_some() && !CLOSING.load(Ordering::SeqCst)\n"
    "    }\n"
    "}\n",
)

# On iOS, `WebviewWindowBuilder::new(...).visible(false)` ignores `visible(false)` and flashes a
# full-screen white WKWebView over the app. Use a true 1x1 hidden WKWebView behind root_view instead.
replace(
    "api/innertube/core/hidden_webview.rs",
    "            app.run_on_main_thread(move || {\n"
    "                let builder = tauri::WebviewWindowBuilder::new(\n"
    "                    &app_for_build,\n"
    "                    &label,\n"
    "                    tauri::WebviewUrl::External(url),\n"
    "                )\n"
    "                .visible(false)\n"
    "                .skip_taskbar(true)\n"
    "                .focused(false);\n"
    "                // WebView2 won't open a second webview on the main window's data\n"
    "                // directory with different arguments (see `webview2`).\n"
    "                #[cfg(windows)]\n"
    "                let builder = builder.additional_browser_args(crate::webview2::BROWSER_ARGS);\n"
    "                match builder.build() {\n"
    "                    Ok(_) => debug!(label = %label, \"Opened hidden WebView job\"),\n"
    "                    Err(error) => warn!(%error, \"Failed to open hidden WebView job\"),\n"
    "                }\n"
    "            })\n",
    "            app.run_on_main_thread(move || {\n"
    "                #[cfg(target_os = \"ios\")]\n"
    "                {\n"
    "                    if crate::ios_chrome::open_hidden_webview(&label, url.as_str()) {\n"
    "                        debug!(label = %label, \"Opened hidden iOS WKWebView job\");\n"
    "                    } else {\n"
    "                        warn!(label = %label, \"Failed to open hidden iOS WKWebView job\");\n"
    "                    }\n"
    "                    let _ = &app_for_build;\n"
    "                    return;\n"
    "                }\n"
    "                #[cfg(not(target_os = \"ios\"))]\n"
    "                {\n"
    "                    let builder = tauri::WebviewWindowBuilder::new(\n"
    "                        &app_for_build,\n"
    "                        &label,\n"
    "                        tauri::WebviewUrl::External(url),\n"
    "                    )\n"
    "                    .visible(false)\n"
    "                    .skip_taskbar(true)\n"
    "                    .focused(false);\n"
    "                    // WebView2 won't open a second webview on the main window's data\n"
    "                    // directory with different arguments (see `webview2`).\n"
    "                    #[cfg(windows)]\n"
    "                    let builder = builder.additional_browser_args(crate::webview2::BROWSER_ARGS);\n"
    "                    match builder.build() {\n"
    "                        Ok(_) => debug!(label = %label, \"Opened hidden WebView job\"),\n"
    "                        Err(error) => warn!(%error, \"Failed to open hidden WebView job\"),\n"
    "                    }\n"
    "                }\n"
    "            })\n",
)
replace(
    "api/innertube/core/hidden_webview.rs",
    "        let _ = app.run_on_main_thread(move || {\n"
    "            if let Some(window) = app_for_close.get_webview_window(&label) {\n"
    "                let _ = window.close();\n"
    "            }\n"
    "        });\n",
    "        let _ = app.run_on_main_thread(move || {\n"
    "            #[cfg(target_os = \"ios\")]\n"
    "            {\n"
    "                crate::ios_chrome::close_hidden_webview(&label);\n"
    "                let _ = &app_for_close;\n"
    "                return;\n"
    "            }\n"
    "            #[cfg(not(target_os = \"ios\"))]\n"
    "            if let Some(window) = app_for_close.get_webview_window(&label) {\n"
    "                let _ = window.close();\n"
    "            }\n"
    "        });\n",
)

# ---------------------------------------------------------------------------
# Full Flow Desktop download parity on iOS:
# - `video_dir` / `audio_dir` / `picture_dir` / `download_dir` return Err on iOS, so fall back to
#   `document_dir()` (exposed in the iOS Files app via UIFileSharingEnabled in Info.ios.plist).
# - `reveal_file` / `open_folder` open the native iOS Share / Save to Files / Save to Photos sheet.
# ---------------------------------------------------------------------------
replace(
    "commands/downloads/naming.rs",
    "    let base = match media_kind {\n"
    "        DownloadMediaKind::Video => app.path().video_dir(),\n"
    "        DownloadMediaKind::Music | DownloadMediaKind::Audio => app.path().audio_dir(),\n"
    "    }\n"
    "    .or_else(|_| app.path().download_dir())\n"
    "    .map_err(|error| download_error(format!(\"Could not resolve a download folder: {error}\")))?;\n"
    "\n"
    "    Ok(base.join(\"Flow\"))\n",
    "    #[cfg(target_os = \"ios\")]\n"
    "    {\n"
    "        let docs = app\n"
    "            .path()\n"
    "            .document_dir()\n"
    "            .map_err(|error| download_error(format!(\"Could not resolve Documents folder: {error}\")))?;\n"
    "        let sub = match media_kind {\n"
    "            DownloadMediaKind::Video => \"Videos\",\n"
    "            DownloadMediaKind::Music | DownloadMediaKind::Audio => \"Music\",\n"
    "        };\n"
    "        return Ok(docs.join(\"Flow\").join(sub));\n"
    "    }\n"
    "    #[cfg(not(target_os = \"ios\"))]\n"
    "    {\n"
    "        let base = match media_kind {\n"
    "            DownloadMediaKind::Video => app.path().video_dir(),\n"
    "            DownloadMediaKind::Music | DownloadMediaKind::Audio => app.path().audio_dir(),\n"
    "        }\n"
    "        .or_else(|_| app.path().download_dir())\n"
    "        .map_err(|error| download_error(format!(\"Could not resolve a download folder: {error}\")))?;\n"
    "\n"
    "        Ok(base.join(\"Flow\"))\n"
    "    }\n",
)
replace(
    "commands/downloads/thumbnail.rs",
    "    app.path()\n"
    "        .picture_dir()\n"
    "        .or_else(|_| app.path().download_dir())\n"
    "        .map(|base| base.join(\"Flow\"))\n",
    "    #[cfg(target_os = \"ios\")]\n"
    "    return app\n"
    "        .path()\n"
    "        .document_dir()\n"
    "        .map(|base| base.join(\"Flow\").join(\"Thumbnails\"))\n"
    "        .map_err(|error| {\n"
    "            ErrorResponse::from(AppError::Internal(format!(\n"
    "                \"Could not resolve a thumbnails folder: {error}\"\n"
    "            )))\n"
    "        });\n"
    "    #[cfg(not(target_os = \"ios\"))]\n"
    "    app.path()\n"
    "        .picture_dir()\n"
    "        .or_else(|_| app.path().download_dir())\n"
    "        .map(|base| base.join(\"Flow\"))\n",
)
replace(
    "media_ext/download/manager.rs",
    "        app.path()\n"
    "            .video_dir()\n"
    "            .or_else(|_| app.path().download_dir())\n"
    "            .ok()\n",
    "        app.path()\n"
    "            .video_dir()\n"
    "            .or_else(|_| app.path().download_dir())\n"
    "            .or_else(|_| app.path().document_dir().map(|d| d.join(\"Flow\")))\n"
    "            .ok()\n",
)
replace(
    "commands/external.rs",
    "pub async fn open_folder(app: &AppHandle, dir: &Path) -> AppResult<()> {\n"
    "    #[cfg(target_os = \"linux\")]\n",
    "pub async fn open_folder(app: &AppHandle, dir: &Path) -> AppResult<()> {\n"
    "    #[cfg(target_os = \"ios\")]\n"
    "    return crate::ios_chrome::open_folder_on_ios(app, dir)\n"
    "        .map_err(|error| AppError::Internal(format!(\"Could not open the folder: {error}\")));\n"
    "    #[cfg(target_os = \"linux\")]\n",
)
replace(
    "commands/external.rs",
    "pub async fn reveal_file(app: &AppHandle, file: &Path) -> AppResult<()> {\n"
    "    match tauri_plugin_opener::reveal_item_in_dir(file) {\n",
    "pub async fn reveal_file(app: &AppHandle, file: &Path) -> AppResult<()> {\n"
    "    #[cfg(target_os = \"ios\")]\n"
    "    return crate::ios_chrome::share_file_on_ios(app, file)\n"
    "        .map_err(|error| AppError::Internal(format!(\"Could not share the file: {error}\")));\n"
    "    match tauri_plugin_opener::reveal_item_in_dir(file) {\n",
)

# ---------------------------------------------------------------------------
# commands/tray.rs: no taskbar progress or badge on iOS.
# ---------------------------------------------------------------------------
replace(
    "commands/tray.rs",
    "use tauri::window::{ProgressBarState, ProgressBarStatus};\n",
    "#[cfg(desktop)]\nuse tauri::window::{ProgressBarState, ProgressBarStatus};\n",
)
replace(
    "commands/tray.rs",
    "/// Show download progress on the taskbar or Dock icon.",
    '''#[cfg(mobile)]
#[tauri::command]
pub async fn set_download_progress(
    _app: AppHandle,
    _percent: Option<u64>,
    _count: u32,
    _paused: bool,
) -> Result<(), ErrorResponse> {
    Ok(())
}

/// Show download progress on the taskbar or Dock icon.''',
)
replace(
    "commands/tray.rs",
    "#[tauri::command]\npub async fn set_download_progress(\n    app: AppHandle,",
    "#[cfg(desktop)]\n#[tauri::command]\npub async fn set_download_progress(\n    app: AppHandle,",
)

# ---------------------------------------------------------------------------
# services/media_keys.rs: the global shortcut plugin is desktop only.
# ---------------------------------------------------------------------------
replace(
    "services/media_keys.rs",
    "use tauri::{AppHandle, Emitter, Listener, Manager, Wry};\n"
    "use tauri_plugin_global_shortcut::{\n"
    "    Builder, Code, GlobalShortcut, GlobalShortcutExt, Shortcut, ShortcutState,\n"
    "};\n",
    "use tauri::{AppHandle, Emitter, Listener, Manager};\n"
    "#[cfg(desktop)]\nuse tauri::Wry;\n"
    "#[cfg(desktop)]\nuse tauri_plugin_global_shortcut::{\n"
    "    Builder, Code, GlobalShortcut, GlobalShortcutExt, Shortcut, ShortcutState,\n"
    "};\n",
)
replace(
    "services/media_keys.rs",
    "// The X11 backend has no key for the combined play/pause media code; XF86AudioPlay is that key.\n"
    "#[cfg(target_os = \"linux\")]\nconst PLAY_PAUSE: Code = Code::MediaPlay;\n"
    "#[cfg(not(target_os = \"linux\"))]\nconst PLAY_PAUSE: Code = Code::MediaPlayPause;\n",
    "// The X11 backend has no key for the combined play/pause media code; XF86AudioPlay is that key.\n"
    "#[cfg(target_os = \"linux\")]\nconst PLAY_PAUSE: Code = Code::MediaPlay;\n"
    "#[cfg(all(desktop, not(target_os = \"linux\")))]\nconst PLAY_PAUSE: Code = Code::MediaPlayPause;\n",
)
replace(
    "services/media_keys.rs",
    "fn command_for(key: Code) -> Option<&'static str> {",
    "#[cfg(desktop)]\nfn command_for(key: Code) -> Option<&'static str> {",
)
replace(
    "services/media_keys.rs",
    "    #[cfg(not(target_os = \"linux\"))]\n    {\n        true\n    }\n}",
    "    #[cfg(all(desktop, not(target_os = \"linux\")))]\n    {\n        true\n    }\n    #[cfg(mobile)]\n    {\n        false\n    }\n}",
)
replace(
    "services/media_keys.rs",
    "/// Takes or releases the keys. Runs on the main thread, as macOS needs for registering them.\n"
    "pub fn set_keys_enabled(",
    "/// Global media keys do not exist on iOS.\n"
    "#[cfg(mobile)]\n"
    "pub fn set_keys_enabled(_app: &AppHandle, _enabled: bool) -> Result<(), String> {\n"
    "    Err(\"global media keys are not available on iOS\".to_string())\n"
    "}\n\n"
    "/// Takes or releases the keys. Runs on the main thread, as macOS needs for registering them.\n"
    "#[cfg(desktop)]\n"
    "pub fn set_keys_enabled(",
)

# ---------------------------------------------------------------------------
# commands/local_media.rs: no folder picker or recycle bin on iOS.
# ---------------------------------------------------------------------------
replace(
    "commands/local_media.rs",
    "/// Asks the person for a folder and adds it. `None` when they cancel the dialog.\n"
    "#[tauri::command]\npub async fn local_media_add_folder(",
    "/// Folder picking is not available on iOS, so this reads as the person cancelling.\n"
    "#[cfg(mobile)]\n#[tauri::command]\n"
    "pub async fn local_media_add_folder(\n"
    "    _title: String,\n    _exclude: bool,\n) -> Result<Option<String>, ErrorResponse> {\n"
    "    Ok(None)\n}\n\n"
    "/// Asks the person for a folder and adds it. `None` when they cancel the dialog.\n"
    "#[cfg(desktop)]\n#[tauri::command]\npub async fn local_media_add_folder(",
)
replace(
    "commands/local_media.rs",
    "fn move_to_trash(path: &Path) -> Result<(), trash::Error> {",
    "#[cfg(mobile)]\n"
    "fn move_to_trash(_path: &Path) -> Result<(), std::io::Error> {\n"
    "    Err(std::io::Error::new(\n"
    "        std::io::ErrorKind::Unsupported,\n"
    "        \"there is no trash on iOS\",\n"
    "    ))\n}\n\n"
    "#[cfg(desktop)]\n"
    "fn move_to_trash(path: &Path) -> Result<(), trash::Error> {",
)

# ---------------------------------------------------------------------------
# services/app_icon.rs: the picked icon is a window or Dock icon. iOS has neither (its home screen
# icon is fixed when the app is installed), and Tauri has no `set_icon` there.
# ---------------------------------------------------------------------------
replace(
    "services/app_icon.rs",
    "        && let Err(error) = window.set_icon(icon)\n",
    "        && let Err(error) = set_window_icon(window, icon)\n",
)
replace(
    "services/app_icon.rs",
    "fn decode(png: &[u8]) -> Option<Image<'static>> {",
    "#[cfg(desktop)]\n"
    "fn set_window_icon<R: Runtime>(window: &WebviewWindow<R>, icon: Image<'_>) -> tauri::Result<()> {\n"
    "    window.set_icon(icon)\n}\n\n"
    "#[cfg(mobile)]\n"
    "fn set_window_icon<R: Runtime>(_window: &WebviewWindow<R>, _icon: Image<'_>) -> tauri::Result<()> {\n"
    "    Ok(())\n}\n\n"
    "fn decode(png: &[u8]) -> Option<Image<'static>> {",
)

# ---------------------------------------------------------------------------
# window_chrome.rs: switching between Flow's own and the system's window frame is desktop only;
# iOS windows have no decorations to set.
# ---------------------------------------------------------------------------
replace(
    "window_chrome.rs",
    "            if let Err(error) = window.set_decorations(buttons.system_frame()) {\n",
    "            if let Err(error) = set_frame(&window, buttons.system_frame()) {\n",
)
replace(
    "window_chrome.rs",
    "#[cfg(test)]\nmod tests {\n",
    "#[cfg(desktop)]\n"
    "fn set_frame<R: Runtime>(window: &tauri::WebviewWindow<R>, system: bool) -> tauri::Result<()> {\n"
    "    window.set_decorations(system)\n}\n\n"
    "#[cfg(mobile)]\n"
    "fn set_frame<R: Runtime>(_window: &tauri::WebviewWindow<R>, _system: bool) -> tauri::Result<()> {\n"
    "    Ok(())\n}\n\n"
    "#[cfg(test)]\nmod tests {\n",
)

# ---------------------------------------------------------------------------
# security/keychain.rs: iOS has one keychain, the "protected data" store (the dependency and its
# `protected` feature come from ios-shared-edits.py). Without this branch iOS fell through to "no
# store", so linking devices and every saved login failed with the keychain error.
# ---------------------------------------------------------------------------
replace(
    "security/keychain.rs",
    "#[cfg(windows)]\nfn open_platform_store() -> keyring_core::Result<Arc<PlatformStore>> {\n",
    '#[cfg(target_os = "ios")]\n'
    "fn open_platform_store() -> keyring_core::Result<Arc<PlatformStore>> {\n"
    "    Ok(apple_native_keyring_store::protected::Store::new()?)\n"
    "}\n\n"
    "#[cfg(windows)]\nfn open_platform_store() -> keyring_core::Result<Arc<PlatformStore>> {\n",
)
replace(
    "security/keychain.rs",
    '#[cfg(not(any(windows, all(unix, not(any(target_os = "ios", target_os = "android"))))))]\n'
    "fn open_platform_store()",
    '#[cfg(not(any(\n    windows,\n    target_os = "ios",\n    all(unix, not(any(target_os = "ios", target_os = "android")))\n)))]\n'
    "fn open_platform_store()",
)

# ---------------------------------------------------------------------------
# sync/identity.rs: name iOS devices "Flow (iOS)" / "Flow (<host> - iOS)" instead of "Flow Desktop (ios)".
# ---------------------------------------------------------------------------
replace(
    "sync/identity.rs",
    '        "linux" => "Linux",\n        other => other,\n',
    '        "linux" => "Linux",\n        "ios" => "iOS",\n        other => other,\n',
)
replace(
    "sync/identity.rs",
    '    format!("Flow Desktop ({label})")\n',
    '    #[cfg(target_os = "ios")]\n'
    '    {\n'
    '        return format!("Flow ({label})");\n'
    '    }\n'
    '    #[cfg(not(target_os = "ios"))]\n'
    '    format!("Flow Desktop ({label})")\n',
)

print("ios-port: done")

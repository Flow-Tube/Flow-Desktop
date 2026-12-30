//! Puts the picked app icon on the system's own entry for Flow, so it shows while Flow is closed
//! too, as the launcher icon does on Flow for Android: the Dock tile on macOS, Flow's shortcuts on
//! Windows and its app menu entry on Linux. Every start puts it back, since an update can bring
//! the entry back with the usual icon.

#[cfg(any(target_os = "linux", test))]
pub(super) mod desktop_entries;
#[cfg(target_os = "macos")]
mod dock_tile;
#[cfg(any(windows, test))]
pub(super) mod ico;
#[cfg(windows)]
pub(super) mod shortcuts;

use tauri::{AppHandle, Runtime};

/// A picked icon: its picture's name (`ghost`, or `ghost-nightly` on nightly builds) and the PNG
/// this build embeds for it.
pub struct Picked {
    pub name: String,
    pub png: &'static [u8],
}

/// `None` gives the entry its usual icon back.
pub fn update<R: Runtime>(app: &AppHandle<R>, picked: Option<Picked>) {
    #[cfg(target_os = "macos")]
    {
        let name = picked.map(|picked| picked.name);
        dock_tile::update(&app.config().identifier, name.as_deref());
    }

    #[cfg(not(target_os = "macos"))]
    {
        use std::sync::{Mutex, PoisonError};
        use tauri::Manager;

        /// One change at a time, in the order they were asked for.
        static UPDATING: Mutex<()> = Mutex::new(());

        let Ok(data_dir) = app.path().app_data_dir() else {
            return;
        };
        std::thread::spawn(move || {
            let _turn = UPDATING.lock().unwrap_or_else(PoisonError::into_inner);
            let icons = data_dir.join("app-icons");
            platform_update(&icons, picked.as_ref());
        });
    }
}

#[cfg(windows)]
fn platform_update(icons: &std::path::Path, picked: Option<&Picked>) {
    let file = picked.and_then(|picked| {
        let path = icons.join(format!("{}.ico", picked.name));
        write_if_changed(&path, &ico::from_png(picked.png)?).then_some(path)
    });
    if picked.is_some() && file.is_none() {
        return;
    }
    let changed = shortcuts::update(file.as_deref());
    tracing::info!(changed, "launcher_icon_shortcuts_updated");
}

#[cfg(target_os = "linux")]
fn platform_update(icons: &std::path::Path, picked: Option<&Picked>) {
    // The Flatpak sandbox cannot write the host's app menu.
    if std::env::var_os("FLATPAK_ID").is_some() {
        return;
    }
    let Some(dirs) = desktop_entries::Dirs::from_env() else {
        return;
    };
    let file = picked.and_then(|picked| {
        let path = icons.join(format!("{}.png", picked.name));
        write_if_changed(&path, picked.png).then_some((picked.name.as_str(), path))
    });
    if picked.is_some() && file.is_none() {
        return;
    }
    let mut programs: Vec<String> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        programs.extend(
            exe.file_name()
                .map(|name| name.to_string_lossy().into_owned()),
        );
        programs.push(exe.to_string_lossy().into_owned());
    }
    programs.extend(std::env::var("APPIMAGE").ok());
    let icon = file.as_ref().map(|(name, path)| (*name, path.as_path()));
    match desktop_entries::update(&dirs, &programs, icon) {
        Ok(changed) => tracing::info!(changed, "launcher_icon_entries_updated"),
        Err(error) => tracing::warn!(%error, "could not update Flow's app menu entry"),
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn platform_update(_icons: &std::path::Path, _picked: Option<&Picked>) {}

/// Writes `bytes` unless the file already holds them; false when it could not be written.
#[cfg(not(target_os = "macos"))]
fn write_if_changed(path: &std::path::Path, bytes: &[u8]) -> bool {
    if std::fs::read(path).is_ok_and(|existing| existing == bytes) {
        return true;
    }
    let written = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| std::fs::write(path, bytes));
    if let Err(error) = &written {
        tracing::warn!(%error, "could not save the app icon file");
    }
    written.is_ok()
}

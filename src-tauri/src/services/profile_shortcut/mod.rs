//! A shortcut that starts Flow in one profile (`--profile=<id>`, read by `shell_pages`): a `.lnk`
//! on the desktop on Windows, an entry in the app menu on Linux. macOS has no shortcut that can
//! carry an argument, and a portable copy may be gone from its drive tomorrow.

use std::path::{Path, PathBuf};

#[cfg(any(target_os = "linux", test))]
mod desktop_entry;
#[cfg(any(windows, test))]
mod file_name;
#[cfg(windows)]
mod shell_link;

/// The side of the square avatar picture the frontend draws.
const ICON_SIDE: u32 = 256;
const MAX_ICON_BYTES: usize = 1024 * 1024;

/// The profile a shortcut opens, and where this build keeps its files.
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub struct Shortcut {
    pub profile_id: String,
    /// The app's identifier, so stable, beta and nightly builds never share an entry.
    pub identifier: String,
    pub data_dir: PathBuf,
}

/// Whether this build can make one.
pub fn supported() -> bool {
    if cfg!(windows) {
        crate::portable::folder().is_none()
    } else if cfg!(target_os = "linux") {
        // The Flatpak sandbox cannot write the host's app menu.
        std::env::var_os("FLATPAK_ID").is_none()
    } else {
        false
    }
}

/// The avatar picture, when it is a PNG of the size asked for.
pub fn decode_icon(base64: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    if base64.len() > MAX_ICON_BYTES / 3 * 4 {
        return None;
    }
    let png = base64::engine::general_purpose::STANDARD
        .decode(base64)
        .ok()?;
    let reader = |bytes| {
        image::ImageReader::with_format(std::io::Cursor::new(bytes), image::ImageFormat::Png)
    };
    // The header alone says the size, before anything is decoded.
    if reader(png.as_slice()).into_dimensions().ok()? != (ICON_SIDE, ICON_SIDE) {
        return None;
    }
    reader(png.as_slice()).decode().ok()?;
    Some(png)
}

fn icon_path(data_dir: &Path, profile_id: &str) -> PathBuf {
    let extension = if cfg!(windows) { "ico" } else { "png" };
    data_dir
        .join("profile-shortcuts")
        .join(format!("{profile_id}.{extension}"))
}

impl Shortcut {
    /// Makes the shortcut, or makes it again with the name and avatar the profile has now.
    pub fn create(&self, label: &str, icon_png: &[u8]) -> std::io::Result<()> {
        if !supported() {
            return Err(std::io::ErrorKind::Unsupported.into());
        }
        #[cfg(windows)]
        let icon =
            super::launcher_icon::ico::from_png(icon_png).ok_or(std::io::ErrorKind::InvalidData)?;
        #[cfg(not(windows))]
        let icon = icon_png;
        let icon_path = icon_path(&self.data_dir, &self.profile_id);
        if let Some(folder) = icon_path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(&icon_path, icon)?;
        self.write(label, &icon_path)
    }

    /// Takes away the shortcut and its icon. One the user moved elsewhere stays, and opens Flow
    /// in the profile it was last in.
    pub fn remove(&self) -> std::io::Result<()> {
        let removed = self.remove_entry();
        remove_if_present(&icon_path(&self.data_dir, &self.profile_id))?;
        removed
    }

    #[cfg(windows)]
    fn write(&self, label: &str, icon: &Path) -> std::io::Result<()> {
        shell_link::create(label, &self.profile_id, icon)
    }

    #[cfg(windows)]
    fn remove_entry(&self) -> std::io::Result<()> {
        if supported() {
            shell_link::remove(&self.profile_id)
        } else {
            Ok(())
        }
    }

    #[cfg(target_os = "linux")]
    fn write(&self, label: &str, icon: &Path) -> std::io::Result<()> {
        // An AppImage's own executable is on a mount that is gone once Flow closes.
        let program = std::env::var_os("APPIMAGE")
            .filter(|_| crate::appimage::in_appimage())
            .map_or_else(std::env::current_exe, |path| Ok(PathBuf::from(path)))?;
        let path = self.entry_path()?;
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(
            path,
            desktop_entry::text(label, &program, &self.profile_id, icon),
        )
    }

    #[cfg(target_os = "linux")]
    fn remove_entry(&self) -> std::io::Result<()> {
        remove_if_present(&self.entry_path()?)
    }

    #[cfg(target_os = "linux")]
    fn entry_path(&self) -> std::io::Result<PathBuf> {
        let dirs = super::launcher_icon::desktop_entries::Dirs::from_env()
            .ok_or(std::io::ErrorKind::NotFound)?;
        Ok(dirs
            .data_home
            .join("applications")
            .join(desktop_entry::file_name(&self.identifier, &self.profile_id)))
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    #[allow(clippy::unused_self)]
    fn write(&self, _label: &str, _icon: &Path) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    #[allow(clippy::unused_self, clippy::unnecessary_wraps)]
    fn remove_entry(&self) -> std::io::Result<()> {
        Ok(())
    }
}

fn remove_if_present(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;

    fn png(side: u32) -> String {
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::RgbaImage::new(side, side)
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        base64::engine::general_purpose::STANDARD.encode(bytes.into_inner())
    }

    #[test]
    fn only_a_png_of_the_asked_size_is_an_icon() {
        assert!(decode_icon(&png(ICON_SIDE)).is_some());
        assert!(decode_icon(&png(64)).is_none());
        assert!(decode_icon("bm90IGEgcG5n").is_none());
        assert!(decode_icon("not base64!").is_none());
        assert!(decode_icon(&"A".repeat(MAX_ICON_BYTES * 2)).is_none());
    }

    #[test]
    fn removing_a_shortcut_takes_its_icon_and_can_be_repeated() {
        let dir = std::env::temp_dir().join(format!("flow-shortcut-{}", uuid::Uuid::new_v4()));
        let shortcut = Shortcut {
            profile_id: "study".into(),
            identifier: format!("test.{}", uuid::Uuid::new_v4()),
            data_dir: dir.clone(),
        };
        let icon = icon_path(&dir, "study");
        std::fs::create_dir_all(icon.parent().unwrap()).unwrap();
        std::fs::write(&icon, b"icon").unwrap();
        shortcut.remove().unwrap();
        assert!(!icon.exists());
        shortcut.remove().unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }
}

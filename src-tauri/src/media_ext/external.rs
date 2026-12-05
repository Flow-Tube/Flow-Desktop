//! Handing a result the built-in player can't open to another app: a torrent's magnet link to
//! the system's torrent app, a file's address to a video player installed here (VLC, IINA, mpv).
//! Players are started directly with the link as one argument, never through a shell.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ExternalPlayer {
    pub id: String,
    pub name: String,
    #[serde(skip)]
    path: PathBuf,
}

/// The players Flow knows how to start: (id, name, macOS app, executable elsewhere, Flatpak id).
const KNOWN: [(&str, &str, &str, &str, &str); 3] = [
    ("vlc", "VLC", "VLC.app", "vlc", "org.videolan.VLC"),
    ("iina", "IINA", "IINA.app", "", ""),
    ("mpv", "mpv", "mpv.app", "mpv", "io.mpv.Mpv"),
];

fn on_path(name: &str) -> Option<PathBuf> {
    find_in(&std::env::var_os("PATH")?, name)
}

fn find_in(paths: &std::ffi::OsStr, name: &str) -> Option<PathBuf> {
    if name.is_empty() {
        return None;
    }
    let exe = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    std::env::split_paths(paths)
        .map(|dir| dir.join(&exe))
        .find(|candidate| candidate.is_file())
}

fn locate(app: &str, exe: &str, flatpak: &str) -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        return [
            Some(PathBuf::from("/Applications")),
            home.map(|h| h.join("Applications")),
        ]
        .into_iter()
        .flatten()
        .map(|dir| dir.join(app))
        .find(|bundle| bundle.is_dir());
    }
    if cfg!(windows) && exe == "vlc" {
        let installed = ["ProgramFiles", "ProgramFiles(x86)"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(|dir| Path::new(&dir).join("VideoLAN").join("VLC").join("vlc.exe"))
            .find(|path| path.is_file());
        if installed.is_some() {
            return installed;
        }
    }
    // A player installed from Flathub is on PATH under its app id (Flatpak's exports/bin).
    on_path(exe).or_else(|| {
        if cfg!(target_os = "linux") {
            on_path(flatpak)
        } else {
            None
        }
    })
}

/// The video players installed on this computer.
pub fn players() -> Vec<ExternalPlayer> {
    KNOWN
        .iter()
        .filter_map(|&(id, name, app, exe, flatpak)| {
            locate(app, exe, flatpak).map(|path| ExternalPlayer {
                id: id.to_string(),
                name: name.to_string(),
                path,
            })
        })
        .collect()
}

/// Starts `player` on `url`; the link is one argument, so nothing in it is ever run.
pub fn play_in(player: &ExternalPlayer, url: &url::Url) -> std::io::Result<()> {
    let mut command = if cfg!(target_os = "macos") {
        let mut open = Command::new("/usr/bin/open");
        open.arg("-a").arg(&player.path).arg(url.as_str());
        open
    } else {
        let mut direct = Command::new(&player.path);
        direct.arg(url.as_str());
        direct
    };
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
}

/// Hands a magnet link to whatever app the system opens magnet links with.
pub fn open_magnet(link: &str) -> Result<(), String> {
    if !link.starts_with("magnet:?xt=urn:btih:") {
        return Err("not a magnet link".into());
    }
    tauri_plugin_opener::open_url(link, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_magnet_links_go_to_the_torrent_app() {
        assert!(open_magnet("https://example.com/x.torrent").is_err());
        assert!(open_magnet("magnet:?xt=urn:sha1:abc").is_err());
    }

    #[test]
    fn finds_a_player_by_name_or_flatpak_id_on_path() {
        let dir = std::env::temp_dir().join(format!("flow-players-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let exe = if cfg!(windows) {
            "io.mpv.Mpv.exe"
        } else {
            "io.mpv.Mpv"
        };
        std::fs::write(dir.join(exe), b"").unwrap();
        let paths = std::env::join_paths([std::path::Path::new("/nowhere"), &dir]).unwrap();
        assert_eq!(find_in(&paths, "io.mpv.Mpv"), Some(dir.join(exe)));
        assert_eq!(find_in(&paths, "mpv"), None);
        assert_eq!(find_in(&paths, ""), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn players_have_unique_ids() {
        let ids: std::collections::HashSet<_> = KNOWN.iter().map(|k| k.0).collect();
        assert_eq!(ids.len(), KNOWN.len());
    }
}

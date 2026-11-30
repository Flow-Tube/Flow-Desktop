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

/// The players Flow knows how to start: (id, name, macOS app, executable elsewhere).
const KNOWN: [(&str, &str, &str, &str); 3] = [
    ("vlc", "VLC", "VLC.app", "vlc"),
    ("iina", "IINA", "IINA.app", ""),
    ("mpv", "mpv", "mpv.app", "mpv"),
];

fn on_path(name: &str) -> Option<PathBuf> {
    if name.is_empty() {
        return None;
    }
    let exe = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|dir| dir.join(&exe))
        .find(|candidate| candidate.is_file())
}

fn locate(app: &str, exe: &str) -> Option<PathBuf> {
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
    on_path(exe)
}

/// The video players installed on this computer.
pub fn players() -> Vec<ExternalPlayer> {
    KNOWN
        .iter()
        .filter_map(|&(id, name, app, exe)| {
            locate(app, exe).map(|path| ExternalPlayer {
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
    fn players_have_unique_ids() {
        let ids: std::collections::HashSet<_> = KNOWN.iter().map(|k| k.0).collect();
        assert_eq!(ids.len(), KNOWN.len());
    }
}

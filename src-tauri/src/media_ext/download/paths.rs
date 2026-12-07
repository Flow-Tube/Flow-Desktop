//! Where a download goes and what it is called: the layout Plex, Jellyfin and Kodi read. A folder
//! library holding the download folder lists the downloads too; hiding them is the library's
//! Excluded folders.

use std::path::{Path, PathBuf};

use crate::commands::downloads::naming::sanitize_file_stem;

/// Earlier builds put this empty file in `Movies` and `Shows`, which made the folder library skip
/// them (`local_media::scan::walk`); it is taken out again, see [`clear_marker`].
const MARKER: &str = ".nomedia";
/// Flow's own folders under the downloads root.
pub const KIND_FOLDERS: [&str; 2] = ["Movies", "Shows"];
/// Unfinished files end in this, distinct from `YouTube` downloads' `.flowpart`.
pub const PART_SUFFIX: &str = "flowtitlepart";
const ROOT_NAME: &str = "Flow Movies & TV";

/// The downloads root: the chosen folder, or `Flow Movies & TV` in the videos folder.
pub fn root(custom: Option<&str>, videos: Option<PathBuf>) -> Result<PathBuf, String> {
    if let Some(custom) = custom.map(str::trim).filter(|c| !c.is_empty()) {
        let path = PathBuf::from(custom);
        if !path.is_absolute() {
            return Err("The download folder must be a full path".into());
        }
        return Ok(path);
    }
    videos
        .map(|dir| dir.join(ROOT_NAME))
        .ok_or_else(|| "No videos or downloads folder to save in".into())
}

/// What a file is named after.
pub struct Naming<'a> {
    pub title: &'a str,
    pub year: Option<i32>,
    /// Season, episode number and episode name, for an episode.
    pub episode: Option<(u32, u32, Option<&'a str>)>,
}

fn with_year(title: &str, year: Option<i32>) -> String {
    match year {
        Some(year) => format!("{title} ({year})"),
        None => title.to_string(),
    }
}

/// Removes the empty marker an earlier build left in one of Flow's own folders; true when one went.
/// One the user wrote (with something in it) stays.
pub async fn clear_marker(kind_folder: &Path) -> bool {
    let marker = kind_folder.join(MARKER);
    tokio::fs::metadata(&marker)
        .await
        .is_ok_and(|meta| meta.is_file() && meta.len() == 0)
        && tokio::fs::remove_file(marker).await.is_ok()
}

/// The file's path without its extension, e.g.
/// `Shows/Severance (2022)/Season 01/Severance (2022) - S01E03 - In Perpetuity`.
pub fn stem(root: &Path, naming: &Naming) -> PathBuf {
    let named = sanitize_file_stem(&with_year(naming.title, naming.year));
    match naming.episode {
        None => root.join(KIND_FOLDERS[0]).join(&named).join(&named),
        Some((season, episode, name)) => {
            let mut file = format!("{named} - S{season:02}E{episode:02}");
            if let Some(name) = name.map(str::trim).filter(|n| !n.is_empty()) {
                file.push_str(" - ");
                file.push_str(name);
            }
            root.join(KIND_FOLDERS[1])
                .join(&named)
                .join(format!("Season {season:02}"))
                .join(sanitize_file_stem(&file))
        }
    }
}

/// `stem` with an extension added, keeping dots the name already has.
pub fn with_extension(stem: &Path, extension: &str) -> PathBuf {
    let mut name = stem.as_os_str().to_os_string();
    name.push(".");
    name.push(extension);
    PathBuf::from(name)
}

/// Free bytes on the disk holding `path`, where the system says.
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub fn free_bytes(path: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let mut at = path;
    while !at.exists() {
        at = at.parent()?;
    }
    let name = std::ffi::CString::new(at.as_os_str().as_bytes()).ok()?;
    let mut stats = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: `name` is a valid C string and `stats` is written by the call before it is read.
    let ok = unsafe { libc::statvfs(name.as_ptr(), stats.as_mut_ptr()) } == 0;
    if !ok {
        return None;
    }
    // SAFETY: statvfs returned 0, so it filled `stats`.
    let stats = unsafe { stats.assume_init() };
    #[allow(clippy::useless_conversion)] // The field types differ between macOS and Linux.
    Some(u64::from(stats.f_bavail).saturating_mul(u64::from(stats.f_frsize)))
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn free_bytes(_path: &Path) -> Option<u64> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_movies_and_episodes_like_a_media_server() {
        let root = Path::new("/v/Flow Movies & TV");
        let movie = stem(
            root,
            &Naming {
                title: "Dune: Part Two",
                year: Some(2024),
                episode: None,
            },
        );
        assert_eq!(
            movie,
            Path::new("/v/Flow Movies & TV/Movies/Dune_ Part Two (2024)/Dune_ Part Two (2024)")
        );
        let episode = stem(
            root,
            &Naming {
                title: "Severance",
                year: Some(2022),
                episode: Some((1, 3, Some("In Perpetuity"))),
            },
        );
        assert_eq!(
            with_extension(&episode, "mp4"),
            Path::new(
                "/v/Flow Movies & TV/Shows/Severance (2022)/Season 01/Severance (2022) - S01E03 - In Perpetuity.mp4"
            )
        );
        assert!(root_or_err("relative/path").is_err());
    }

    fn root_or_err(custom: &str) -> Result<PathBuf, String> {
        root(Some(custom), None)
    }

    #[test]
    fn free_space_is_known_here() {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        assert!(free_bytes(&std::env::temp_dir().join("not/yet/made")).is_some_and(|b| b > 0));
    }
}

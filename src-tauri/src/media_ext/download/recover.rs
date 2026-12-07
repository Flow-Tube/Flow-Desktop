//! Finding saved movies and episodes the list doesn't know: files in the download folder from
//! another install or an earlier build, or a list lost with its database. A file is named from its
//! Plex-style name through TMDB, the same reading local folders get; only sure matches are added.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use sqlx::SqlitePool;
use tauri::{AppHandle, Manager};

use super::job::SavedSubtitle;
use super::{manager, paths, sidecar};
use crate::db::title_downloads::{self as store, TitleDownload};
use crate::titles::filename;
use crate::titles::id::TitleId;
use crate::titles::local_match;
use crate::titles::tmdb::Tmdb;

/// `Movies/<title>/<file>` and `Shows/<title>/Season 01/<file>`, with a folder or two of room.
const MAX_DEPTH: usize = 4;
/// Files looked up in one scan; the rest wait for the next.
const PER_SCAN: usize = 300;
const SUBTITLE_EXTENSIONS: [&str; 4] = ["srt", "vtt", "ass", "ssa"];

static RUNNING: AtomicBool = AtomicBool::new(false);

/// Video files under the root's `Movies` and `Shows` folders, nearest first; unfinished parts and
/// hidden files left out.
pub fn video_files(root: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut stack: Vec<(PathBuf, usize)> = paths::KIND_FOLDERS
        .iter()
        .map(|kind| (root.join(kind), 0))
        .collect();
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            if name.to_string_lossy().starts_with('.') {
                continue;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            if file_type.is_dir() {
                if depth < MAX_DEPTH {
                    stack.push((path, depth + 1));
                }
            } else if file_type.is_file()
                && crate::local_media::formats::kind_of(&path)
                    == Some(crate::local_media::MediaKind::Video)
            {
                found.push(path);
            }
        }
    }
    found.sort();
    found
}

/// What the file's name and its folders below the root say it is.
fn read_name(root: &Path, file: &Path) -> Option<filename::ParsedName> {
    let stem = file.file_stem()?.to_string_lossy().into_owned();
    let mut folders: Vec<String> = file
        .parent()?
        .strip_prefix(root)
        .ok()?
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    folders.reverse();
    let folders: Vec<&str> = folders.iter().map(String::as_str).collect();
    filename::parse(&stem, &folders)
}

/// Subtitles saved beside a file as `<name>.<lang>[.forced][.n].<ext>`.
fn subtitles_beside(file: &Path) -> Vec<SavedSubtitle> {
    let (Some(dir), Some(stem)) = (file.parent(), file.file_stem()) else {
        return Vec::new();
    };
    let prefix = format!("{}.", stem.to_string_lossy());
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<SavedSubtitle> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let tags = name.strip_prefix(&prefix)?;
            let (tags, extension) = tags.rsplit_once('.')?;
            if !SUBTITLE_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()) {
                return None;
            }
            let mut parts = tags.split('.');
            let lang = parts.next().filter(|l| !l.is_empty())?.to_string();
            let forced = parts.next() == Some("forced");
            Some(SavedSubtitle {
                label: lang.clone(),
                lang,
                forced,
                path: entry.path().to_string_lossy().into_owned(),
            })
        })
        .collect();
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}

/// Kept for offline use, as a download made in the app keeps it.
async fn details(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    media: TitleId,
) -> (Option<String>, Option<String>, serde_json::Value) {
    match media {
        TitleId::Episode {
            show,
            season,
            episode,
        } => {
            let Ok(season_info) = tmdb.season(pool, show, season).await else {
                return (
                    None,
                    None,
                    serde_json::json!({ "season": season, "episode": episode }),
                );
            };
            let Some(found) = season_info
                .episodes
                .into_iter()
                .find(|e| e.number == episode)
            else {
                return (
                    None,
                    None,
                    serde_json::json!({ "season": season, "episode": episode }),
                );
            };
            let json = serde_json::json!({
                "overview": found.overview,
                "runtimeMin": found.runtime_min,
                "airDate": found.air_date,
                "season": season,
                "episode": episode,
            });
            (
                Some(found.name).filter(|n| !n.is_empty()),
                found.still,
                json,
            )
        }
        TitleId::Movie(id) => match tmdb.movie(pool, id).await {
            Ok(movie) => {
                let json = serde_json::json!({
                    "overview": movie.summary.overview,
                    "runtimeMin": movie.runtime_min,
                    "genres": movie.genres,
                    "rating": movie.summary.rating,
                    "certification": movie.certification,
                });
                (None, movie.summary.backdrop, json)
            }
            Err(_) => (None, None, serde_json::json!({})),
        },
        TitleId::Show(_) => (None, None, serde_json::json!({})),
    }
}

async fn layout_of(file: &Path, container: &str) -> &'static str {
    if container == "mp4"
        && crate::media_ext::playback::saved::scan(file)
            .await
            .is_ok_and(|(_, parts)| !parts.is_empty())
    {
        "fragmented"
    } else {
        "file"
    }
}

/// The saved title for one file, or `None` when its name isn't a sure match.
async fn record_for(
    app: &AppHandle,
    tmdb: &Tmdb,
    pool: &SqlitePool,
    root: &Path,
    file: &Path,
) -> crate::errors::AppResult<Option<TitleDownload>> {
    let Some(parsed) = read_name(root, file) else {
        return Ok(None);
    };
    let Some(found) = local_match::find(tmdb, pool, &parsed).await? else {
        return Ok(None);
    };
    if !found.sure {
        return Ok(None);
    }
    let media = found.media;
    let media_id = media.to_string();
    // A copy the list already has, still on disk, stays as it is.
    if let Some(known) = store::get(pool, &media_id).await?
        && Path::new(&known.file_path).is_file()
    {
        return Ok(None);
    }
    let probed = {
        let path = file.to_path_buf();
        tokio::task::spawn_blocking(move || {
            crate::local_media::probe::probe_file(&path, crate::local_media::MediaKind::Video)
        })
        .await
        .unwrap_or_default()
    };
    let meta = tokio::fs::metadata(file).await?;
    let container = file
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let (episode_name, still, details) = details(tmdb, pool, media).await;
    let art_dir = manager::art_dir(app, &media_id);
    let poster = manager::save_art(
        found.summary.poster.as_deref(),
        art_dir.as_deref(),
        "poster",
    )
    .await;
    let still = manager::save_art(still.as_deref(), art_dir.as_deref(), "still").await;
    let duration_ms = i64::try_from(probed.duration_ms).unwrap_or(0);
    let skips = crate::titles::skips::marks(
        tmdb,
        pool,
        media,
        u64::try_from(duration_ms).ok().filter(|d| *d > 0),
    )
    .await
    .unwrap_or_default();
    let (kind, tmdb_id, season, episode) = match media {
        TitleId::Episode {
            show,
            season,
            episode,
        } => ("episode", show, Some(season), Some(episode)),
        TitleId::Movie(id) | TitleId::Show(id) => ("movie", id, None, None),
    };
    let extra_audio = sidecar::beside(file);
    let size = meta.len()
        + extra_audio
            .iter()
            .filter_map(|(_, path)| std::fs::metadata(path).ok())
            .map(|m| m.len())
            .sum::<u64>();
    let created_at = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or_else(|| chrono::Utc::now().timestamp_millis());
    Ok(Some(TitleDownload {
        media_id,
        kind: kind.into(),
        tmdb_id: i64::try_from(tmdb_id).unwrap_or(0),
        season: season.map(i64::from),
        episode: episode.map(i64::from),
        title: found.summary.title,
        episode_name,
        year: found.summary.year.map(i64::from),
        file_path: file.to_string_lossy().into_owned(),
        layout: layout_of(file, &container).await.into(),
        container,
        size_bytes: i64::try_from(size).unwrap_or(i64::MAX),
        duration_ms,
        height: Some(i64::from(probed.height)).filter(|h| *h > 0),
        video_codec: Some(probed.video_codec).filter(|c| !c.is_empty()),
        audio_codec: Some(probed.audio_codec).filter(|c| !c.is_empty()),
        audio_lang: extra_audio.first().map(|(lang, _)| lang.clone()),
        subtitles_json: serde_json::to_string(&subtitles_beside(file))
            .unwrap_or_else(|_| "[]".into()),
        source: String::new(),
        poster_path: poster,
        still_path: still,
        details_json: details.to_string(),
        skips_json: serde_json::to_string(&skips).unwrap_or_else(|_| "[]".into()),
        created_at,
    }))
}

/// Adds the files in `root` the list doesn't have; returns how many. A scan already going makes
/// this one return 0, and a file whose lookup failed (offline) waits for the next scan.
pub async fn run(app: &AppHandle, tmdb: &Tmdb, pool: &SqlitePool, root: &Path) -> usize {
    if RUNNING.swap(true, Ordering::AcqRel) {
        return 0;
    }
    let mut cleared = false;
    for kind in paths::KIND_FOLDERS {
        cleared |= paths::clear_marker(&root.join(kind)).await;
    }
    // The launch scan of local folders skipped these folders while the marker was there.
    if cleared
        && let Some(scanner) =
            app.try_state::<std::sync::Arc<crate::local_media::scanner::LocalMediaScanner>>()
    {
        scanner.request(app.clone(), crate::db::device::pool(pool).clone());
    }
    let known: std::collections::HashSet<String> = store::list(pool)
        .await
        .map(|rows| rows.into_iter().map(|r| r.file_path).collect())
        .unwrap_or_default();
    let files = {
        let root = root.to_path_buf();
        tokio::task::spawn_blocking(move || video_files(&root))
            .await
            .unwrap_or_default()
    };
    let mut added = 0;
    for file in files
        .into_iter()
        .filter(|f| !known.contains(&*f.to_string_lossy()))
        .take(PER_SCAN)
    {
        match record_for(app, tmdb, pool, root, &file).await {
            Ok(Some(record)) => {
                if store::upsert(pool, &record).await.is_ok() {
                    added += 1;
                }
            }
            Ok(None) => {}
            Err(error) => tracing::debug!(%error, "[titles] reading a saved file failed"),
        }
    }
    RUNNING.store(false, Ordering::Release);
    added
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("flow-recover-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"").unwrap();
    }

    #[test]
    fn finds_videos_in_flows_own_folders_only() {
        let dir = TempDir::new();
        let root = dir.0.as_path();
        let episode = root
            .join("Shows/Severance (2022)/Season 01/Severance (2022) - S01E03 - In Perpetuity.mp4");
        let movie = root.join("Movies/Arrival (2016)/Arrival (2016).mkv");
        touch(&episode);
        touch(&movie);
        touch(&root.join("Movies/Arrival (2016)/Arrival (2016).en.srt"));
        touch(&root.join("Movies/Dune (2021)/Dune (2021).flowtitlepart"));
        touch(&root.join("Movies/.hidden/x.mp4"));
        touch(&root.join("Other/clip.mp4"));
        assert_eq!(video_files(root), vec![movie, episode]);
    }

    #[test]
    fn reads_the_name_flow_saves_under() {
        let root = Path::new("/d");
        let parsed = read_name(
            root,
            Path::new("/d/Shows/Goblin Slayer (2018)/Season 01/Goblin Slayer (2018) - S01E05 - Adventures and Daily Life.mp4"),
        )
        .unwrap();
        assert_eq!(parsed.title, "Goblin Slayer");
        assert_eq!(parsed.year, Some(2018));
        assert_eq!(
            parsed.part,
            filename::Part::Episode {
                season: 1,
                episode: 5
            }
        );
        let parsed = read_name(
            root,
            Path::new("/d/Movies/Arrival (2016)/Arrival (2016).mp4"),
        )
        .unwrap();
        assert_eq!(
            (parsed.title.as_str(), parsed.year, parsed.part),
            ("Arrival", Some(2016), filename::Part::Whole)
        );
    }

    #[test]
    fn subtitles_beside_a_file_keep_their_language() {
        let dir = TempDir::new();
        let file = dir.0.join("Show - S01E01.mp4");
        touch(&file);
        touch(&dir.0.join("Show - S01E01.en.srt"));
        touch(&dir.0.join("Show - S01E01.ja.forced.vtt"));
        touch(&dir.0.join("Show - S01E02.en.srt"));
        let found = subtitles_beside(&file);
        let langs: Vec<(&str, bool)> = found.iter().map(|s| (s.lang.as_str(), s.forced)).collect();
        assert_eq!(langs, vec![("en", false), ("ja", true)]);
    }
}

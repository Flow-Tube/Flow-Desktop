//! Local file matching commands (Phase 5): run the matcher, list the matches for review, and keep
//! the viewer's choice. The frontend only calls them while the Movies & TV setting is on. The
//! webview names files by id; the path never leaves the backend except as the file's own name and
//! its folders inside the library, for the review list.

use std::path::Path;

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;

use crate::db::title_local_matches::{self as store, Confidence, LocalMatch};
use crate::db::{device, local_media};
use crate::errors::{AppError, ErrorResponse};
use crate::local_media::FolderRole;
use crate::security::validation::validate_local_media_id;
use crate::titles::filename::Part;
use crate::titles::id::TitleId;
use crate::titles::local_match;
use crate::titles::tmdb::Tmdb;

type CommandResult<T> = Result<T, ErrorResponse>;

const MAX_TITLE_CHARS: usize = 300;
const POSTER_PREFIX: &str = "https://image.tmdb.org/";

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// A match with what the review list shows of its file.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMatchView {
    #[serde(flatten)]
    pub found: LocalMatch,
    pub file_name: String,
    /// The folders inside the library, "Shows/Breaking Bad/Season 01".
    pub location: String,
    pub duration_ms: i64,
    /// What the file's name says, to start a search from: "The Office US", season 2, episode 1.
    pub name_title: Option<String>,
    pub name_season: Option<u32>,
    pub name_episode: Option<u32>,
}

/// The chosen library folders, for reading names from the folders inside them.
async fn roots(pool: &SqlitePool) -> Result<Vec<String>, ErrorResponse> {
    Ok(local_media::folders(device::pool(pool))
        .await?
        .into_iter()
        .filter(|(_, role)| *role == FolderRole::Include)
        .map(|(path, _)| path)
        .collect())
}

fn location(path: &str, root: &Path) -> String {
    let inside = Path::new(path)
        .parent()
        .and_then(|parent| parent.strip_prefix(root).ok())
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    let root_name = root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    [root_name, inside]
        .into_iter()
        .filter(|p| !p.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

/// Matches the library's new and changed videos; returns how many were written.
#[tauri::command]
pub async fn titles_local_match_run(pool: State<'_, SqlitePool>) -> CommandResult<usize> {
    let files = local_media::files(device::pool(&pool)).await?;
    let roots = roots(&pool).await?;
    Ok(local_match::run(&Tmdb::from_settings(), &pool, &files, &roots, now_ms()).await)
}

/// Every match of a file still in the library, newest first.
#[tauri::command]
pub async fn titles_local_matches(
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<LocalMatchView>> {
    let files = local_media::files(device::pool(&pool)).await?;
    let roots = roots(&pool).await?;
    let by_id: std::collections::HashMap<&str, &crate::local_media::LocalMediaFile> =
        files.iter().map(|f| (f.id.as_str(), f)).collect();
    Ok(store::all(&pool)
        .await?
        .into_iter()
        .filter_map(|found| {
            let file = by_id.get(found.file_id.as_str())?;
            let name = local_match::read_name(file, &roots);
            let (name_season, name_episode) = match name.as_ref().map(|n| n.part) {
                Some(Part::Episode { season, episode }) => (Some(season), Some(episode)),
                Some(Part::Absolute(episode)) => (None, Some(episode)),
                _ => (None, None),
            };
            Some(LocalMatchView {
                file_name: file.file_name.clone(),
                location: location(&file.path, local_match::library_root(file, &roots)),
                duration_ms: file.duration_ms,
                name_title: name.map(|n| n.title),
                name_season,
                name_episode,
                found,
            })
        })
        .collect())
}

/// The viewer's choice for a file: a movie or an episode, or `None` for "not a title".
#[tauri::command]
pub async fn titles_local_match_set(
    file_id: String,
    media_id: Option<String>,
    title: String,
    year: Option<u16>,
    poster: Option<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    validate_local_media_id(&file_id)?;
    if let Some(id) = media_id.as_deref()
        && !matches!(
            TitleId::parse(id),
            Some(TitleId::Movie(_) | TitleId::Episode { .. })
        )
    {
        return Err(AppError::Validation("Invalid title ID".into()).into());
    }
    if title.chars().count() > MAX_TITLE_CHARS
        || poster
            .as_deref()
            .is_some_and(|p| !p.starts_with(POSTER_PREFIX) || p.len() > 2_048)
    {
        return Err(AppError::Validation("Invalid title".into()).into());
    }
    let file = local_media::file(device::pool(&pool), &file_id)
        .await?
        .ok_or_else(|| AppError::Validation("Unknown file".into()))?;
    let confidence = if media_id.is_some() {
        Confidence::Sure
    } else {
        Confidence::None
    };
    store::put(
        &pool,
        &LocalMatch {
            file_id,
            media_id,
            title,
            year,
            poster,
            confidence,
            confirmed: true,
            modified_ms: file.modified_ms,
            matched_at: now_ms(),
        },
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_location_starts_at_the_library_folder() {
        assert_eq!(
            location(
                "/media/Shows/Breaking Bad/Season 01/S01E02.mkv",
                Path::new("/media/Shows")
            ),
            "Shows/Breaking Bad/Season 01"
        );
        assert_eq!(
            location("/media/Movies/Arrival.mkv", Path::new("/media/Movies")),
            "Movies"
        );
    }
}

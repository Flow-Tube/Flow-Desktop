//! Movies & TV tracker commands: statuses, ratings, notes and reminders. The frontend only calls
//! them while the Movies & TV setting is on.

use sqlx::SqlitePool;
use tauri::State;

use crate::db::titles::{self as store, LibraryEntry};
use crate::errors::{AppError, ErrorResponse};
use crate::titles::id::TitleId;
use crate::titles::tracking::{self, TrackChange};

type CommandResult<T> = Result<T, ErrorResponse>;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn parse_id(id: &str) -> Result<TitleId, AppError> {
    TitleId::parse(id).ok_or_else(|| AppError::Validation("Invalid title ID".into()))
}

/// Changes a title's status, rating, notes, reminder or rewatch count, adding it when it isn't
/// tracked yet; returns the title as stored.
#[tauri::command]
pub async fn titles_track(
    entry: LibraryEntry,
    change: TrackChange,
    pool: State<'_, SqlitePool>,
) -> CommandResult<LibraryEntry> {
    Ok(tracking::track(&pool, &entry, change, now_ms()).await?)
}

/// Rates a movie or episode on its own, 1 to 10, or clears the rating.
#[tauri::command]
pub async fn titles_rate_progress(
    id: String,
    rating: Option<u8>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    Ok(store::set_progress_rating(&pool, parse_id(&id)?, rating, now_ms()).await?)
}

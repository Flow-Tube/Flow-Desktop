//! Movies & TV tracker commands: statuses, ratings, notes, reminders and the diary. The frontend
//! only calls them while the Movies & TV setting is on.

use serde::Deserialize;
use sqlx::SqlitePool;
use tauri::State;

use crate::db::title_diary::{self as diary, DiaryEntry, DiaryKind, DiarySource, NewDiary};
use crate::db::titles::{self as store, LibraryEntry};
use crate::errors::{AppError, ErrorResponse};
use crate::titles::id::TitleId;
use crate::titles::tmdb::Tmdb;
use crate::titles::tracker::clean_note;
use crate::titles::tracking::{self, BulkMark, TrackChange};

type CommandResult<T> = Result<T, ErrorResponse>;

const MAX_DIARY_PAGE: u32 = 200;
const MAX_MARKED_AT_ONCE: usize = 5_000;
const MAX_TITLE_CHARS: usize = 300;
const MAX_POSTER_CHARS: usize = 2_048;
/// A diary date may sit a day ahead, for time zones.
const FUTURE_SLACK_MS: i64 = 86_400_000;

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

/// A page of the diary, newest first, optionally of one title.
#[tauri::command]
pub async fn titles_diary(
    kind: Option<DiaryKind>,
    title: Option<String>,
    offset: Option<u32>,
    limit: Option<u32>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<DiaryEntry>> {
    let title = title.as_deref().map(parse_id).transpose()?;
    Ok(diary::diary(
        &pool,
        kind.unwrap_or_default(),
        title,
        offset.unwrap_or(0),
        limit.unwrap_or(50).min(MAX_DIARY_PAGE),
    )
    .await?)
}

/// A watch the viewer writes in the diary: a rewatch, or one from before, with its date.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaryInput {
    media_id: String,
    title: String,
    poster: Option<String>,
    watched_at: Option<i64>,
    #[serde(default)]
    rewatch: bool,
    rating: Option<u8>,
    note: Option<String>,
}

fn check_date(watched_at: Option<i64>, now: i64) -> Result<(), AppError> {
    if watched_at.is_some_and(|at| !(0..=now + FUTURE_SLACK_MS).contains(&at)) {
        return Err(AppError::Validation("That date is out of range".into()));
    }
    Ok(())
}

#[tauri::command]
pub async fn titles_diary_add(
    line: DiaryInput,
    pool: State<'_, SqlitePool>,
) -> CommandResult<DiaryEntry> {
    let now = now_ms();
    let title = line.title.trim().to_string();
    if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
        return Err(AppError::Validation("Invalid title name".into()).into());
    }
    if line
        .poster
        .as_ref()
        .is_some_and(|p| p.len() > MAX_POSTER_CHARS || !p.starts_with("https://"))
    {
        return Err(AppError::Validation("Invalid poster address".into()).into());
    }
    check_date(line.watched_at, now)?;
    let new = NewDiary {
        media: parse_id(&line.media_id)?,
        title,
        poster: line.poster,
        episodes: None,
        watched_at: line.watched_at,
        rewatch: line.rewatch,
        rating: line.rating,
        note: clean_note(line.note)?,
        source: DiarySource::Manual,
    };
    let id = tracking::log_watch(&pool, &new, now).await?;
    diary::diary_get(&pool, id)
        .await?
        .ok_or_else(|| AppError::Internal("The diary line wasn't stored".into()).into())
}

/// Changes a diary line's date, rating and note.
#[tauri::command]
pub async fn titles_diary_edit(
    id: i64,
    watched_at: Option<i64>,
    rating: Option<u8>,
    note: Option<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    check_date(watched_at, now_ms())?;
    Ok(diary::diary_edit(&pool, id, watched_at, rating, note).await?)
}

#[tauri::command]
pub async fn titles_diary_remove(id: i64, pool: State<'_, SqlitePool>) -> CommandResult<()> {
    Ok(diary::diary_remove(&*pool, id).await?)
}

/// An episode to mark up to.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct EpisodeNumber {
    season: u32,
    episode: u32,
}

/// Marks every aired episode up to one, or the whole show, watched at once.
#[tauri::command]
pub async fn titles_mark_show(
    tmdb: u64,
    up_to: Option<EpisodeNumber>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<BulkMark> {
    Ok(tracking::mark_show(
        &Tmdb::from_settings(),
        &pool,
        tmdb,
        up_to.map(|n| (n.season, n.episode)),
        now_ms(),
    )
    .await?)
}

/// Takes a bulk mark back, as its Undo.
#[tauri::command]
pub async fn titles_undo_mark(mark: BulkMark, pool: State<'_, SqlitePool>) -> CommandResult<()> {
    if mark.ids.len() > MAX_MARKED_AT_ONCE {
        return Err(AppError::Validation("Too many episodes at once".into()).into());
    }
    Ok(tracking::undo_mark(&pool, &mark, now_ms()).await?)
}

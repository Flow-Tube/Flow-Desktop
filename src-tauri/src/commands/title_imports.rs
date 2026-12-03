//! Movies & TV imports from other apps' export files: read and match a file (with progress),
//! write it once the viewer has checked the unsure rows, list past imports and undo one. The
//! frontend only calls these while the Movies & TV setting is on.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;
use tauri::ipc::Channel;

use crate::api::http::bounded_join;
use crate::db::title_imports::{self as store, ImportRecord};
use crate::errors::{AppError, ErrorResponse};
use crate::titles::import::apply::{Target, apply};
use crate::titles::import::matcher::{AT_ONCE, Matched, match_row};
use crate::titles::import::{ImportRow, ImportSource, Parsed, RowKind, read_file};
use crate::titles::model::{TitleKind, TitleSummary};
use crate::titles::tmdb::Tmdb;

type CommandResult<T> = Result<T, ErrorResponse>;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// A file read and matched, waiting for the viewer to check it. One at a time.
struct Session {
    id: u64,
    file_name: String,
    parsed: Parsed,
    matched: Vec<Matched>,
}

static SESSION: LazyLock<Mutex<Option<Session>>> = LazyLock::new(|| Mutex::new(None));

fn session() -> std::sync::MutexGuard<'static, Option<Session>> {
    SESSION
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgress {
    pub done: usize,
    pub total: usize,
}

/// A row the viewer is asked about.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnsureRow {
    pub row: usize,
    pub title: String,
    pub year: Option<u16>,
    pub show: bool,
    pub candidates: Vec<TitleSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub session: u64,
    pub source: ImportSource,
    pub file_name: String,
    pub rows: usize,
    pub sure: usize,
    pub movies: usize,
    pub shows: usize,
    pub watches: usize,
    pub episodes: usize,
    pub ratings: usize,
    pub watchlist: usize,
    pub lists: usize,
    pub unsure: Vec<UnsureRow>,
    pub notes: Vec<String>,
}

fn preview(session: &Session) -> ImportPreview {
    let rows = &session.parsed.rows;
    let sure: Vec<&Matched> = session.matched.iter().filter(|m| m.sure).collect();
    let row_of = |m: &Matched| &rows[m.row];
    let mut lists: Vec<&str> = rows
        .iter()
        .flat_map(|r| &r.lists)
        .map(String::as_str)
        .collect();
    lists.sort_unstable();
    lists.dedup();
    ImportPreview {
        session: session.id,
        source: session.parsed.source,
        file_name: session.file_name.clone(),
        rows: rows.len(),
        sure: sure.len(),
        movies: sure
            .iter()
            .filter(|m| m.title.as_ref().is_some_and(|t| t.kind == TitleKind::Movie))
            .count(),
        shows: sure
            .iter()
            .filter(|m| m.title.as_ref().is_some_and(|t| t.kind == TitleKind::Tv))
            .count(),
        watches: rows.iter().map(|r| r.watches.len()).sum(),
        episodes: rows
            .iter()
            .map(|r| r.episodes.len() + r.anime_watched.unwrap_or(0) as usize)
            .sum(),
        ratings: rows.iter().filter(|r| r.rating.is_some()).count(),
        watchlist: rows.iter().filter(|r| r.watchlist).count(),
        lists: lists.len(),
        unsure: session
            .matched
            .iter()
            .filter(|m| !m.sure)
            .map(|m| {
                let row = row_of(m);
                UnsureRow {
                    row: m.row,
                    title: row.title.clone(),
                    year: row.year,
                    show: matches!(
                        row.kind,
                        Some(RowKind::Show | RowKind::Episode | RowKind::Anime { movie: false })
                    ),
                    candidates: m.candidates.clone(),
                }
            })
            .collect(),
        notes: session.parsed.notes.clone(),
    }
}

struct Progress<'a> {
    done: AtomicUsize,
    total: usize,
    channel: &'a Channel<ImportProgress>,
}

async fn match_one(
    client: &Tmdb,
    pool: &SqlitePool,
    index: usize,
    row: &ImportRow,
    anilist: &HashMap<u64, u64>,
    progress: &Progress<'_>,
) -> Matched {
    let found = match_row(client, pool, index, row, anilist).await;
    let done = progress.done.fetch_add(1, Ordering::Relaxed) + 1;
    if done.is_multiple_of(10) || done == progress.total {
        let _ = progress.channel.send(ImportProgress {
            done,
            total: progress.total,
        });
    }
    found
}

/// Reads an export and finds its titles on TMDB, reporting progress as rows are matched.
#[tauri::command]
pub async fn titles_import_read(
    path: String,
    on_progress: Channel<ImportProgress>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<ImportPreview> {
    let path = PathBuf::from(path);
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let parsed = tokio::task::spawn_blocking(move || read_file(&path))
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
    if parsed.rows.is_empty() {
        return Err(
            AppError::Validation("There are no movies or shows in that file".into()).into(),
        );
    }
    let mal: Vec<u64> = parsed
        .rows
        .iter()
        .filter(|r| matches!(r.kind, Some(RowKind::Anime { .. })) && r.ids.anilist.is_none())
        .filter_map(|r| r.ids.mal)
        .collect();
    let anilist = if mal.is_empty() {
        HashMap::new()
    } else {
        crate::titles::anilist::ids_for_mal(&pool, &mal)
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(%error, "[titles] MyAnimeList ids couldn't be looked up");
                HashMap::new()
            })
    };
    let client = Tmdb::from_settings();
    let total = parsed.rows.len();
    let _ = on_progress.send(ImportProgress { done: 0, total });
    let progress = Progress {
        done: AtomicUsize::new(0),
        total,
        channel: &on_progress,
    };
    let rows = &parsed.rows;
    let mut matched = bounded_join(0..total, AT_ONCE, |i| {
        match_one(&client, &pool, i, &rows[i], &anilist, &progress)
    })
    .await;
    matched.sort_by_key(|m| m.row);
    let id = u64::try_from(now_ms()).unwrap_or(0);
    let session = Session {
        id,
        file_name,
        parsed,
        matched,
    };
    let out = preview(&session);
    *self::session() = Some(session);
    tracing::info!(
        source = out.source.as_str(),
        rows = out.rows,
        sure = out.sure,
        unsure = out.unsure.len(),
        "[titles] import read"
    );
    Ok(out)
}

/// The viewer's answer for an unsure row.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPick {
    pub row: usize,
    pub kind: TitleKind,
    pub tmdb: u64,
}

/// Writes the read file: every sure row plus the unsure rows the viewer picked a title for.
#[tauri::command]
pub async fn titles_import_apply(
    session: u64,
    picks: Vec<ImportPick>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<ImportRecord> {
    let Some(held) = self::session().take().filter(|s| s.id == session) else {
        return Err(
            AppError::Validation("Read the file again; this import has expired".into()).into(),
        );
    };
    let client = Tmdb::from_settings();
    let mut targets: Vec<(usize, Target)> = held
        .matched
        .iter()
        .filter(|m| m.sure)
        .filter_map(|m| {
            Some((
                m.row,
                Target {
                    title: m.title.clone()?,
                    episode: m.episode,
                    cour: m.cour,
                },
            ))
        })
        .collect();
    for pick in picks {
        let Some(found) = held.matched.get(pick.row).filter(|m| !m.sure) else {
            continue;
        };
        let title = match found
            .candidates
            .iter()
            .find(|c| c.kind == pick.kind && c.tmdb == pick.tmdb)
        {
            Some(title) => title.clone(),
            None => match pick.kind {
                TitleKind::Movie => client.movie(&pool, pick.tmdb).await?.summary,
                TitleKind::Tv => client.show(&pool, pick.tmdb).await?.summary,
            },
        };
        targets.push((
            pick.row,
            Target {
                title,
                episode: None,
                cour: None,
            },
        ));
    }
    let rows: Vec<_> = targets
        .into_iter()
        .map(|(row, target)| (&held.parsed.rows[row], target))
        .collect();
    let record = apply(&pool, held.parsed.source, &held.file_name, &rows, now_ms()).await?;
    tracing::info!(
        titles = record.titles,
        episodes = record.episodes,
        diary = record.diary,
        "[titles] import written"
    );
    Ok(record)
}

/// Forgets a read file the viewer closed without importing.
#[tauri::command]
pub fn titles_import_cancel() {
    *session() = None;
}

#[tauri::command]
pub async fn titles_imports(pool: State<'_, SqlitePool>) -> CommandResult<Vec<ImportRecord>> {
    Ok(store::imports(&pool).await?)
}

#[tauri::command]
pub async fn titles_import_undo(id: i64, pool: State<'_, SqlitePool>) -> CommandResult<()> {
    Ok(store::undo(&pool, id, now_ms()).await?)
}

/// Writes the profile's Movies & TV data to `path`, picked in a save dialog, in `format`.
#[tauri::command]
pub async fn titles_export(
    format: crate::titles::export::ExportFormat,
    path: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    let path = PathBuf::from(path);
    let wanted = format.extension();
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(wanted))
    {
        return Err(AppError::Validation(format!("Save it as a .{wanted} file")).into());
    }
    let text = crate::titles::export::export(&pool, format).await?;
    tokio::fs::write(&path, text)
        .await
        .map_err(|e| AppError::Internal(format!("Couldn't write the export: {}", e.kind())))?;
    Ok(())
}

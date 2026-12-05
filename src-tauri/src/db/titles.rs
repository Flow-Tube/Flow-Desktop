//! Movies & TV rows in the active profile's database: the TMDB response cache, the tracked titles
//! and what has been watched. None of it is synced or read by the recommenders; the tracker's rows
//! go into master backups (`db::title_tracker`).

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use crate::errors::{AppError, AppResult};
use crate::titles::id::TitleId;
use crate::titles::model::TitleKind;
use crate::titles::tracker::TrackStatus;

/// Cached responses older than this go when new ones are stored.
const CACHE_KEEP_SECS: i64 = 30 * 86_400;

pub struct CacheHit {
    pub body: String,
    pub etag: Option<String>,
    pub fetched_at: i64,
}

pub async fn cache_get(pool: &SqlitePool, url: &str) -> AppResult<Option<CacheHit>> {
    let row: Option<(String, Option<String>, i64)> =
        sqlx::query_as("SELECT body, etag, fetched_at FROM titles_cache WHERE url = ?")
            .bind(url)
            .fetch_optional(pool)
            .await?;
    Ok(row.map(|(body, etag, fetched_at)| CacheHit {
        body,
        etag,
        fetched_at,
    }))
}

pub async fn cache_put(
    pool: &SqlitePool,
    url: &str,
    body: &str,
    etag: Option<&str>,
    now: i64,
) -> AppResult<()> {
    sqlx::query("INSERT INTO titles_cache (url, body, etag, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(url) DO UPDATE SET body = excluded.body, etag = excluded.etag, fetched_at = excluded.fetched_at")
        .bind(url)
        .bind(body)
        .bind(etag)
        .bind(now)
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM titles_cache WHERE fetched_at < ?")
        .bind(now.saturating_sub(CACHE_KEEP_SECS))
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn cache_touch(pool: &SqlitePool, url: &str, now: i64) -> AppResult<()> {
    sqlx::query("UPDATE titles_cache SET fetched_at = ? WHERE url = ?")
        .bind(now)
        .bind(url)
        .execute(pool)
        .await?;
    Ok(())
}

/// A title the viewer tracks: its status (the watchlist is Plan to watch), rating and notes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntry {
    pub id: String,
    pub kind: TitleKind,
    pub tmdb: u64,
    pub title: String,
    pub year: Option<u16>,
    pub poster: Option<String>,
    #[serde(default)]
    pub added_at: i64,
    #[serde(default)]
    pub status: TrackStatus,
    /// 1 to 10, half stars on five.
    #[serde(default)]
    pub rating: Option<u8>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub rewatches: u32,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub finished_at: Option<i64>,
    /// The viewer's own reminder choice; `None` follows the status.
    #[serde(default)]
    pub remind: Option<bool>,
    #[serde(default)]
    pub updated_at: i64,
}

impl LibraryEntry {
    /// A title not tracked yet, as Plan to watch with nothing set.
    pub fn untracked(
        kind: TitleKind,
        tmdb: u64,
        title: String,
        year: Option<u16>,
        poster: Option<String>,
    ) -> Self {
        let id = match kind {
            TitleKind::Movie => TitleId::Movie(tmdb),
            TitleKind::Tv => TitleId::Show(tmdb),
        };
        Self {
            id: id.to_string(),
            kind,
            tmdb,
            title,
            year,
            poster,
            added_at: 0,
            status: TrackStatus::Plan,
            rating: None,
            notes: None,
            rewatches: 0,
            started_at: None,
            finished_at: None,
            remind: None,
            updated_at: 0,
        }
    }

    /// The id this entry's kind and number make; a row is only written when its `id` matches.
    pub fn title_id(&self) -> TitleId {
        match self.kind {
            TitleKind::Movie => TitleId::Movie(self.tmdb),
            TitleKind::Tv => TitleId::Show(self.tmdb),
        }
    }
}

#[derive(sqlx::FromRow)]
struct LibraryRow {
    id: String,
    kind: String,
    tmdb_id: i64,
    title: String,
    year: Option<i64>,
    poster: Option<String>,
    added_at: i64,
    status: String,
    rating: Option<i64>,
    notes: Option<String>,
    rewatches: i64,
    started_at: Option<i64>,
    finished_at: Option<i64>,
    remind: Option<bool>,
    updated_at: i64,
}

const LIBRARY_COLUMNS: &str = "id, kind, tmdb_id, title, year, poster, added_at, status, rating, notes, rewatches, started_at, finished_at, remind, updated_at";

fn library_entry(row: LibraryRow) -> Option<LibraryEntry> {
    Some(LibraryEntry {
        kind: match row.kind.as_str() {
            "movie" => TitleKind::Movie,
            "tv" => TitleKind::Tv,
            _ => return None,
        },
        id: row.id,
        tmdb: u64::try_from(row.tmdb_id).ok()?,
        title: row.title,
        year: row.year.and_then(|y| u16::try_from(y).ok()),
        poster: row.poster,
        added_at: row.added_at,
        status: TrackStatus::parse(&row.status).unwrap_or_default(),
        rating: row.rating.and_then(|r| u8::try_from(r).ok()),
        notes: row.notes,
        rewatches: u32::try_from(row.rewatches).unwrap_or(0),
        started_at: row.started_at,
        finished_at: row.finished_at,
        remind: row.remind,
        updated_at: row.updated_at,
    })
}

pub async fn library(pool: &SqlitePool) -> AppResult<Vec<LibraryEntry>> {
    let rows: Vec<LibraryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {LIBRARY_COLUMNS} FROM title_library ORDER BY added_at DESC, id"
    )))
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().filter_map(library_entry).collect())
}

/// One tracked title, or `None` when it isn't in the library.
pub async fn library_get<'e>(
    db: impl sqlx::SqliteExecutor<'e>,
    id: TitleId,
) -> AppResult<Option<LibraryEntry>> {
    let row: Option<LibraryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {LIBRARY_COLUMNS} FROM title_library WHERE id = ?"
    )))
    .bind(id.to_string())
    .fetch_optional(db)
    .await?;
    Ok(row.and_then(library_entry))
}

/// Writes every column of the entry, keeping the row's first `added_at`.
pub async fn library_put<'e>(
    db: impl sqlx::SqliteExecutor<'e>,
    entry: &LibraryEntry,
    now: i64,
) -> AppResult<()> {
    if TitleId::parse(&entry.id) != Some(entry.title_id()) {
        return Err(AppError::Validation("Invalid title ID".into()));
    }
    sqlx::query(
        "INSERT INTO title_library (id, kind, tmdb_id, title, year, poster, added_at, updated_at, status, rating, notes, rewatches, started_at, finished_at, remind) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, poster = excluded.poster, updated_at = excluded.updated_at, \
         status = excluded.status, rating = excluded.rating, notes = excluded.notes, rewatches = excluded.rewatches, \
         started_at = excluded.started_at, finished_at = excluded.finished_at, remind = excluded.remind",
    )
    .bind(&entry.id)
    .bind(entry.kind.as_str())
    .bind(i64::try_from(entry.tmdb).unwrap_or(i64::MAX))
    .bind(&entry.title)
    .bind(entry.year.map(i64::from))
    .bind(&entry.poster)
    .bind(now)
    .bind(now)
    .bind(entry.status.as_str())
    .bind(entry.rating.map(i64::from))
    .bind(&entry.notes)
    .bind(i64::from(entry.rewatches))
    .bind(entry.started_at)
    .bind(entry.finished_at)
    .bind(entry.remind)
    .execute(db)
    .await?;
    Ok(())
}

pub async fn library_remove<'e>(db: impl sqlx::SqliteExecutor<'e>, id: TitleId) -> AppResult<()> {
    sqlx::query("DELETE FROM title_library WHERE id = ?")
        .bind(id.to_string())
        .execute(db)
        .await?;
    Ok(())
}

/// Adds the entry as Plan to watch (keeping its first `added_at` and what the viewer set) or
/// removes it.
pub async fn set_saved(
    pool: &SqlitePool,
    entry: &LibraryEntry,
    saved: bool,
    now: i64,
) -> AppResult<()> {
    if TitleId::parse(&entry.id) != Some(entry.title_id()) {
        return Err(AppError::Validation("Invalid title ID".into()));
    }
    if !saved {
        return library_remove(pool, entry.title_id()).await;
    }
    sqlx::query(
        "INSERT INTO title_library (id, kind, tmdb_id, title, year, poster, added_at, updated_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'plan') \
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, poster = excluded.poster, updated_at = excluded.updated_at",
    )
    .bind(&entry.id)
    .bind(entry.kind.as_str())
    .bind(i64::try_from(entry.tmdb).unwrap_or(i64::MAX))
    .bind(&entry.title)
    .bind(entry.year.map(i64::from))
    .bind(&entry.poster)
    .bind(now)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub media_id: String,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub watched: bool,
    pub updated_at: i64,
    /// The viewer's rating of this movie or episode, 1 to 10.
    pub rating: Option<u8>,
}

type ProgressRow = (
    String,
    Option<i64>,
    Option<i64>,
    i64,
    i64,
    bool,
    i64,
    Option<i64>,
);

/// The movie's row, or every episode row of the show. TMDB numbers movies and shows apart, so
/// the kind is part of the key.
pub async fn progress_for(
    pool: &SqlitePool,
    kind: TitleKind,
    tmdb: u64,
) -> AppResult<Vec<Progress>> {
    let rows: Vec<ProgressRow> = sqlx::query_as(
        "SELECT media_id, season, episode, position_ms, duration_ms, watched, updated_at, rating FROM title_progress \
         WHERE tmdb_id = ? AND kind = ? ORDER BY season, episode",
    )
    .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
    .bind(match kind {
        TitleKind::Movie => "movie",
        TitleKind::Tv => "episode",
    })
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(
            |(media_id, season, episode, position_ms, duration_ms, watched, updated_at, rating)| {
                Progress {
                    media_id,
                    season: season.and_then(|s| u32::try_from(s).ok()),
                    episode: episode.and_then(|e| u32::try_from(e).ok()),
                    position_ms,
                    duration_ms,
                    watched,
                    updated_at,
                    rating: rating.and_then(|r| u8::try_from(r).ok()),
                }
            },
        )
        .collect())
}

/// A played title that isn't in the library yet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlayedTitle {
    pub kind: TitleKind,
    pub tmdb: u64,
    pub watched: bool,
    pub first_played: i64,
    pub last_played: i64,
}

/// Titles watched, or played at least `min_position_ms`, that aren't tracked; newest first.
pub async fn untracked_played(
    pool: &SqlitePool,
    min_position_ms: i64,
    limit: i64,
) -> AppResult<Vec<PlayedTitle>> {
    let rows: Vec<(String, i64, bool, i64, i64)> = sqlx::query_as(
        "SELECT p.kind, p.tmdb_id, MAX(p.watched), MIN(p.updated_at), MAX(p.updated_at) FROM title_progress p \
         WHERE NOT EXISTS (SELECT 1 FROM title_library l WHERE l.tmdb_id = p.tmdb_id \
                           AND l.kind = CASE p.kind WHEN 'movie' THEN 'movie' ELSE 'tv' END) \
         GROUP BY p.kind, p.tmdb_id HAVING MAX(p.watched) = 1 OR MAX(p.position_ms) >= ? \
         ORDER BY MAX(p.updated_at) DESC LIMIT ?",
    )
    .bind(min_position_ms)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(kind, tmdb, watched, first_played, last_played)| {
            Some(PlayedTitle {
                kind: match kind.as_str() {
                    "movie" => TitleKind::Movie,
                    "episode" => TitleKind::Tv,
                    _ => return None,
                },
                tmdb: u64::try_from(tmdb).ok()?,
                watched,
                first_played,
                last_played,
            })
        })
        .collect())
}

/// A title the viewer played lately, newest first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecentTitle {
    pub kind: TitleKind,
    pub tmdb: u64,
}

const RECENT_ROWS: i64 = 500;

/// The titles played lately, newest first.
pub async fn recent_titles(pool: &SqlitePool) -> AppResult<Vec<RecentTitle>> {
    let rows: Vec<(String, i64)> = sqlx::query_as(
        "SELECT kind, tmdb_id FROM title_progress \
         ORDER BY updated_at DESC, media_id LIMIT ?",
    )
    .bind(RECENT_ROWS)
    .fetch_all(pool)
    .await?;
    let mut seen = std::collections::HashSet::new();
    Ok(rows
        .into_iter()
        .filter_map(|(kind, tmdb)| {
            let kind = match kind.as_str() {
                "movie" => TitleKind::Movie,
                "episode" => TitleKind::Tv,
                _ => return None,
            };
            let tmdb = u64::try_from(tmdb).ok()?;
            seen.insert((kind, tmdb))
                .then_some(RecentTitle { kind, tmdb })
        })
        .collect())
}

/// The newest movie or episode row of a title on the continue watching shelf.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContinueRow {
    pub kind: TitleKind,
    pub tmdb: u64,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub watched: bool,
    pub updated_at: i64,
}

type ContinueSql = (String, i64, Option<i64>, Option<i64>, i64, i64, bool, i64);

/// Each title's newest row, newest title first, leaving out titles removed from the shelf and not
/// played since. Rows marked watched together share a time, so the highest episode wins.
pub async fn continue_rows(pool: &SqlitePool, limit: i64) -> AppResult<Vec<ContinueRow>> {
    let rows: Vec<ContinueSql> = sqlx::query_as(
        "SELECT kind, tmdb_id, season, episode, position_ms, duration_ms, watched, updated_at FROM ( \
           SELECT *, ROW_NUMBER() OVER (PARTITION BY kind, tmdb_id ORDER BY updated_at DESC, season DESC, episode DESC) AS n, \
                  MAX(dismissed_at) OVER (PARTITION BY kind, tmdb_id) AS dismissed \
           FROM title_progress) \
         WHERE n = 1 AND (dismissed IS NULL OR updated_at > dismissed) \
         ORDER BY updated_at DESC LIMIT ?",
    )
    .bind(limit)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(
            |(kind, tmdb, season, episode, position_ms, duration_ms, watched, updated_at)| {
                Some(ContinueRow {
                    kind: match kind.as_str() {
                        "movie" => TitleKind::Movie,
                        "episode" => TitleKind::Tv,
                        _ => return None,
                    },
                    tmdb: u64::try_from(tmdb).ok()?,
                    season: season.and_then(|s| u32::try_from(s).ok()),
                    episode: episode.and_then(|e| u32::try_from(e).ok()),
                    position_ms,
                    duration_ms,
                    watched,
                    updated_at,
                })
            },
        )
        .collect())
}

/// Takes a title off the continue watching shelf until something of it is played again.
pub async fn dismiss_continue(
    pool: &SqlitePool,
    kind: TitleKind,
    tmdb: u64,
    now: i64,
) -> AppResult<()> {
    sqlx::query("UPDATE title_progress SET dismissed_at = ? WHERE kind = ? AND tmdb_id = ?")
        .bind(now)
        .bind(match kind {
            TitleKind::Movie => "movie",
            TitleKind::Tv => "episode",
        })
        .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
        .execute(pool)
        .await?;
    Ok(())
}

/// The row columns for a movie or episode id: kind, TMDB number, season, episode.
pub fn progress_key(id: TitleId) -> AppResult<(&'static str, u64, Option<u32>, Option<u32>)> {
    match id {
        TitleId::Movie(tmdb) => Ok(("movie", tmdb, None, None)),
        TitleId::Episode {
            show,
            season,
            episode,
        } => Ok(("episode", show, Some(season), Some(episode))),
        TitleId::Show(_) => Err(AppError::Validation(
            "A show can't be marked watched; mark its episodes".into(),
        )),
    }
}

/// Share of the runtime after which a movie or episode counts as watched.
const WATCHED_SHARE: f64 = 0.9;
const MAX_DURATION_MS: i64 = 24 * 3_600_000;

/// What one progress save changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SavedProgress {
    /// Watched now.
    pub watched: bool,
    /// This save crossed the 90% line, so the viewer just finished it.
    pub finished_now: bool,
    /// It was watched before this play.
    pub was_watched: bool,
}

#[allow(clippy::cast_precision_loss)]
fn past_watched_line(position_ms: i64, duration_ms: i64) -> bool {
    duration_ms > 0 && position_ms as f64 >= duration_ms as f64 * WATCHED_SHARE
}

/// Saves where playback got to. Past 90% it also counts as watched, and stays watched when the
/// title is played again from the start.
pub async fn save_progress(
    pool: &SqlitePool,
    id: TitleId,
    position_ms: i64,
    duration_ms: i64,
    now: i64,
) -> AppResult<SavedProgress> {
    if !(1..=MAX_DURATION_MS).contains(&duration_ms) || !(0..=duration_ms).contains(&position_ms) {
        return Err(AppError::Validation("Invalid playback position".into()));
    }
    let (kind, tmdb, season, episode) = progress_key(id)?;
    let finished = past_watched_line(position_ms, duration_ms);
    let media_id = id.to_string();
    let mut tx = pool.begin().await?;
    let before: Option<(i64, i64, bool)> = sqlx::query_as(
        "SELECT position_ms, duration_ms, watched FROM title_progress WHERE media_id = ?",
    )
    .bind(&media_id)
    .fetch_optional(&mut *tx)
    .await?;
    let watched: bool = sqlx::query_scalar(
        "INSERT INTO title_progress (media_id, kind, tmdb_id, season, episode, position_ms, duration_ms, watched, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(media_id) DO UPDATE SET position_ms = excluded.position_ms, duration_ms = excluded.duration_ms, \
         watched = MAX(title_progress.watched, excluded.watched), updated_at = excluded.updated_at \
         RETURNING watched",
    )
    .bind(&media_id)
    .bind(kind)
    .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
    .bind(season.map(i64::from))
    .bind(episode.map(i64::from))
    .bind(position_ms)
    .bind(duration_ms)
    .bind(finished)
    .bind(now)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    let was_past =
        before.is_some_and(|(position, duration, _)| past_watched_line(position, duration));
    Ok(SavedProgress {
        watched,
        finished_now: finished && !was_past,
        was_watched: before.is_some_and(|(_, _, watched)| watched),
    })
}

/// Sets or clears the viewer's rating of a movie or episode.
pub async fn set_progress_rating(
    pool: &SqlitePool,
    id: TitleId,
    rating: Option<u8>,
    now: i64,
) -> AppResult<()> {
    if rating.is_some_and(|r| !(1..=10).contains(&r)) {
        return Err(AppError::Validation("Ratings go from 1 to 10".into()));
    }
    let (kind, tmdb, season, episode) = progress_key(id)?;
    sqlx::query(
        "INSERT INTO title_progress (media_id, kind, tmdb_id, season, episode, rating, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(media_id) DO UPDATE SET rating = excluded.rating",
    )
    .bind(id.to_string())
    .bind(kind)
    .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
    .bind(season.map(i64::from))
    .bind(episode.map(i64::from))
    .bind(rating.map(i64::from))
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

/// Takes the watched mark off, keeping where each was paused; rows with nothing else go.
pub async fn clear_watched(pool: &SqlitePool, ids: &[TitleId]) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for id in ids {
        let media_id = id.to_string();
        sqlx::query("UPDATE title_progress SET watched = 0 WHERE media_id = ?")
            .bind(&media_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "DELETE FROM title_progress WHERE media_id = ? AND position_ms = 0 AND rating IS NULL",
        )
        .bind(&media_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Marks movies or episodes watched, or forgets them, in one transaction. Returns the ones that
/// weren't watched before.
pub async fn set_watched(
    pool: &SqlitePool,
    ids: &[TitleId],
    watched: bool,
    now: i64,
) -> AppResult<Vec<TitleId>> {
    let mut tx = pool.begin().await?;
    let mut changed = Vec::new();
    for id in ids {
        let (kind, tmdb, season, episode) = progress_key(*id)?;
        let media_id = id.to_string();
        let was_watched: Option<bool> =
            sqlx::query_scalar("SELECT watched FROM title_progress WHERE media_id = ?")
                .bind(&media_id)
                .fetch_optional(&mut *tx)
                .await?;
        if watched != was_watched.unwrap_or(false) {
            changed.push(*id);
        }
        if watched {
            sqlx::query(
                "INSERT INTO title_progress (media_id, kind, tmdb_id, season, episode, watched, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?) \
                 ON CONFLICT(media_id) DO UPDATE SET watched = 1, updated_at = excluded.updated_at",
            )
            .bind(&media_id)
            .bind(kind)
            .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
            .bind(season.map(i64::from))
            .bind(episode.map(i64::from))
            .bind(now)
            .execute(&mut *tx)
            .await?;
        } else {
            sqlx::query("DELETE FROM title_progress WHERE media_id = ?")
                .bind(&media_id)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(changed)
}

/// Notifications kept this long are dropped; a release only counts for a few days anyway.
const AIR_NOTIFIED_KEEP_MS: i64 = 60 * 24 * 3_600_000;

/// Which of these movie or episode ids already had their notification.
pub async fn air_notified(pool: &SqlitePool, ids: &[String]) -> AppResult<HashSet<String>> {
    let mut told = HashSet::new();
    for chunk in ids.chunks(500) {
        let marks = vec!["?"; chunk.len()].join(",");
        let sql = format!("SELECT id FROM title_air_notified WHERE id IN ({marks})");
        let mut query = sqlx::query_scalar::<_, String>(sqlx::AssertSqlSafe(sql));
        for id in chunk {
            query = query.bind(id);
        }
        told.extend(query.fetch_all(pool).await?);
    }
    Ok(told)
}

/// Keeps these ids from being announced again, and forgets old ones.
pub async fn mark_air_notified(pool: &SqlitePool, ids: &[String], now: i64) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for id in ids {
        sqlx::query("INSERT OR IGNORE INTO title_air_notified (id, notified_at) VALUES (?, ?)")
            .bind(id)
            .bind(now)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("DELETE FROM title_air_notified WHERE notified_at < ?")
        .bind(now - AIR_NOTIFIED_KEEP_MS)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn matrix() -> LibraryEntry {
        LibraryEntry::untracked(TitleKind::Movie, 603, "The Matrix".into(), Some(1999), None)
    }

    #[tokio::test]
    async fn continue_rows_are_each_titles_newest_until_dismissed() {
        let pool = pool().await;
        let episode = |season, episode| TitleId::Episode {
            show: 127_529,
            season,
            episode,
        };
        save_progress(&pool, episode(1, 8), 3_000_000, 3_100_000, 10)
            .await
            .unwrap();
        save_progress(&pool, episode(2, 1), 1_948_124, 3_797_719, 20)
            .await
            .unwrap();
        save_progress(&pool, TitleId::Movie(603), 60_000, 8_000_000, 15)
            .await
            .unwrap();
        let rows = continue_rows(&pool, 10).await.unwrap();
        assert_eq!(
            rows.iter()
                .map(|r| (r.kind, r.tmdb, r.season, r.episode, r.watched))
                .collect::<Vec<_>>(),
            [
                (TitleKind::Tv, 127_529, Some(2), Some(1), false),
                (TitleKind::Movie, 603, None, None, false)
            ]
        );

        dismiss_continue(&pool, TitleKind::Tv, 127_529, 30)
            .await
            .unwrap();
        assert_eq!(continue_rows(&pool, 10).await.unwrap().len(), 1);
        // Playing any episode again brings the show back.
        save_progress(&pool, episode(2, 1), 2_000_000, 3_797_719, 40)
            .await
            .unwrap();
        assert_eq!(continue_rows(&pool, 10).await.unwrap()[0].tmdb, 127_529);
    }

    #[tokio::test]
    async fn library_add_keeps_first_added_and_remove_deletes() {
        let pool = pool().await;
        set_saved(&pool, &matrix(), true, 10).await.unwrap();
        set_saved(
            &pool,
            &LibraryEntry {
                title: "Matrix".into(),
                ..matrix()
            },
            true,
            20,
        )
        .await
        .unwrap();
        let list = library(&pool).await.unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!((list[0].title.as_str(), list[0].added_at), ("Matrix", 10));
        set_saved(&pool, &matrix(), false, 30).await.unwrap();
        assert!(library(&pool).await.unwrap().is_empty());
        let wrong = LibraryEntry {
            id: "title:t603".into(),
            ..matrix()
        };
        assert!(set_saved(&pool, &wrong, true, 1).await.is_err());
    }

    #[tokio::test]
    async fn episodes_are_marked_and_unmarked() {
        let pool = pool().await;
        let e = |n| TitleId::Episode {
            show: 1399,
            season: 1,
            episode: n,
        };
        assert_eq!(
            set_watched(&pool, &[e(1), e(2)], true, 5).await.unwrap(),
            [e(1), e(2)]
        );
        assert_eq!(
            set_watched(&pool, &[e(1), e(2)], true, 5).await.unwrap(),
            []
        );
        set_watched(&pool, &[e(1)], false, 6).await.unwrap();
        set_watched(&pool, &[TitleId::Movie(1399)], true, 5)
            .await
            .unwrap();
        let rows = progress_for(&pool, TitleKind::Tv, 1399).await.unwrap();
        assert_eq!(
            rows.iter()
                .map(|p| (p.media_id.as_str(), p.watched))
                .collect::<Vec<_>>(),
            [("title:e1399:1:2", true)]
        );
        assert!(
            set_watched(&pool, &[TitleId::Show(1399)], true, 7)
                .await
                .is_err()
        );
        // Movie 1399 is a different title from show 1399.
        assert_eq!(
            progress_for(&pool, TitleKind::Movie, 1399)
                .await
                .unwrap()
                .len(),
            1
        );
        // Clearing keeps where an episode was paused; one with nothing else goes.
        save_progress(&pool, e(3), 60_000, 3_000_000, 8)
            .await
            .unwrap();
        set_watched(&pool, &[e(3)], true, 9).await.unwrap();
        clear_watched(&pool, &[e(2), e(3)]).await.unwrap();
        let rows = progress_for(&pool, TitleKind::Tv, 1399).await.unwrap();
        assert_eq!(
            rows.iter()
                .map(|p| (p.media_id.as_str(), p.watched, p.position_ms))
                .collect::<Vec<_>>(),
            [("title:e1399:1:3", false, 60_000)]
        );
        // Nothing of this reaches watch_history.
        let history: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM watch_history")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(history, 0);
    }

    #[tokio::test]
    async fn progress_saves_and_turns_watched_near_the_end() {
        let pool = pool().await;
        let id = TitleId::Movie(603);
        let first = save_progress(&pool, id, 60_000, 8_160_000, 1)
            .await
            .unwrap();
        assert!(!first.watched && !first.finished_now && !first.was_watched);
        let end = save_progress(&pool, id, 7_400_000, 8_160_000, 2)
            .await
            .unwrap();
        assert!(end.watched && end.finished_now && !end.was_watched);
        // Still in the credits: not finished a second time.
        let credits = save_progress(&pool, id, 7_500_000, 8_160_000, 3)
            .await
            .unwrap();
        assert!(!credits.finished_now);
        // Played again from the start: the position moves, the watched mark stays.
        let again = save_progress(&pool, id, 1_000, 8_160_000, 4).await.unwrap();
        assert!(again.watched && again.was_watched && !again.finished_now);
        let rewatched = save_progress(&pool, id, 7_400_000, 8_160_000, 5)
            .await
            .unwrap();
        assert!(rewatched.finished_now && rewatched.was_watched);
        let rows = progress_for(&pool, TitleKind::Movie, 603).await.unwrap();
        assert_eq!((rows[0].position_ms, rows[0].watched), (7_400_000, true));
        for (position, duration) in [(-1, 10), (11, 10), (0, 0)] {
            assert!(
                save_progress(&pool, id, position, duration, 4)
                    .await
                    .is_err()
            );
        }
        assert!(
            save_progress(&pool, TitleId::Show(1), 0, 10, 4)
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn played_titles_outside_the_library_are_found() {
        let pool = pool().await;
        save_progress(&pool, TitleId::Movie(603), 30_000, 8_000_000, 1)
            .await
            .unwrap();
        save_progress(&pool, TitleId::Movie(27205), 300_000, 8_000_000, 2)
            .await
            .unwrap();
        set_watched(
            &pool,
            &[TitleId::Episode {
                show: 1399,
                season: 1,
                episode: 1,
            }],
            true,
            3,
        )
        .await
        .unwrap();
        let found = untracked_played(&pool, 120_000, 10).await.unwrap();
        assert_eq!(
            found
                .iter()
                .map(|t| (t.kind, t.tmdb, t.watched))
                .collect::<Vec<_>>(),
            [
                (TitleKind::Tv, 1399, true),
                (TitleKind::Movie, 27205, false)
            ]
        );
        set_saved(
            &pool,
            &LibraryEntry::untracked(TitleKind::Tv, 1399, "Game of Thrones".into(), None, None),
            true,
            4,
        )
        .await
        .unwrap();
        assert_eq!(untracked_played(&pool, 120_000, 10).await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn saved_titles_migrate_to_a_status() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        let mut before = sqlx::migrate!("./migrations");
        let count = before.migrations.iter().filter(|m| m.version < 53).count();
        before.migrations = before.migrations[..count].to_vec().into();
        before.run(&pool).await.unwrap();
        for (id, kind, tmdb, title) in [
            ("title:m603", "movie", 603, "The Matrix"),
            ("title:m27205", "movie", 27205, "Inception"),
            ("title:t1399", "tv", 1399, "Game of Thrones"),
            ("title:t1396", "tv", 1396, "Breaking Bad"),
        ] {
            sqlx::query("INSERT INTO title_library (id, kind, tmdb_id, title, added_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)")
                .bind(id)
                .bind(kind)
                .bind(tmdb)
                .bind(title)
                .execute(&pool)
                .await
                .unwrap();
        }
        for (media, kind, tmdb, watched, at) in [
            ("title:m603", "movie", 603, 1, 50),
            ("title:e1399:1:1", "episode", 1399, 0, 40),
        ] {
            sqlx::query("INSERT INTO title_progress (media_id, kind, tmdb_id, position_ms, duration_ms, watched, updated_at) VALUES (?, ?, ?, 1000, 2000, ?, ?)")
                .bind(media)
                .bind(kind)
                .bind(tmdb)
                .bind(watched)
                .bind(at)
                .execute(&pool)
                .await
                .unwrap();
        }
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let mut statuses: Vec<_> = library(&pool)
            .await
            .unwrap()
            .into_iter()
            .map(|e| (e.id, e.status, e.started_at, e.finished_at))
            .collect();
        statuses.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            statuses,
            [
                ("title:m27205".to_string(), TrackStatus::Plan, None, None),
                (
                    "title:m603".to_string(),
                    TrackStatus::Completed,
                    None,
                    Some(50)
                ),
                ("title:t1396".to_string(), TrackStatus::Plan, None, None),
                (
                    "title:t1399".to_string(),
                    TrackStatus::Watching,
                    Some(40),
                    None
                ),
            ]
        );
    }

    #[tokio::test]
    async fn recent_titles_are_judged_by_their_last_play() {
        let pool = pool().await;
        let episode = |e| TitleId::Episode {
            show: 1399,
            season: 1,
            episode: e,
        };
        save_progress(&pool, episode(1), 3_000_000, 3_000_000, 10)
            .await
            .unwrap();
        save_progress(&pool, TitleId::Movie(603), 600_000, 8_000_000, 20)
            .await
            .unwrap();
        save_progress(&pool, episode(2), 60_000, 3_000_000, 30)
            .await
            .unwrap();
        save_progress(&pool, TitleId::Movie(27205), 7_900_000, 8_000_000, 40)
            .await
            .unwrap();
        let recent = recent_titles(&pool).await.unwrap();
        let seen: Vec<(TitleKind, u64)> = recent.iter().map(|t| (t.kind, t.tmdb)).collect();
        assert_eq!(
            seen,
            [
                (TitleKind::Movie, 27205),
                (TitleKind::Tv, 1399),
                (TitleKind::Movie, 603)
            ]
        );
    }
}

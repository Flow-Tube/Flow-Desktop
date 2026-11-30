//! Movies & TV rows in the active profile's database: the TMDB response cache, the watchlist
//! and what has been watched. None of it is synced, backed up or read by the recommenders.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use crate::errors::{AppError, AppResult};
use crate::titles::id::TitleId;
use crate::titles::model::TitleKind;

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
}

type LibraryRow = (
    String,
    String,
    i64,
    String,
    Option<i64>,
    Option<String>,
    i64,
);

fn library_entry(
    (id, kind, tmdb, title, year, poster, added_at): LibraryRow,
) -> Option<LibraryEntry> {
    Some(LibraryEntry {
        kind: match kind.as_str() {
            "movie" => TitleKind::Movie,
            "tv" => TitleKind::Tv,
            _ => return None,
        },
        id,
        tmdb: u64::try_from(tmdb).ok()?,
        title,
        year: year.and_then(|y| u16::try_from(y).ok()),
        poster,
        added_at,
    })
}

pub async fn library(pool: &SqlitePool) -> AppResult<Vec<LibraryEntry>> {
    let rows: Vec<LibraryRow> = sqlx::query_as("SELECT id, kind, tmdb_id, title, year, poster, added_at FROM title_library ORDER BY added_at DESC, id")
        .fetch_all(pool)
        .await?;
    Ok(rows.into_iter().filter_map(library_entry).collect())
}

/// Adds the entry (keeping its first `added_at`) or removes it.
pub async fn set_saved(
    pool: &SqlitePool,
    entry: &LibraryEntry,
    saved: bool,
    now: i64,
) -> AppResult<()> {
    let expected = match entry.kind {
        TitleKind::Movie => TitleId::Movie(entry.tmdb),
        TitleKind::Tv => TitleId::Show(entry.tmdb),
    };
    if TitleId::parse(&entry.id) != Some(expected) {
        return Err(AppError::Validation("Invalid title ID".into()));
    }
    if !saved {
        sqlx::query("DELETE FROM title_library WHERE id = ?")
            .bind(&entry.id)
            .execute(pool)
            .await?;
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO title_library (id, kind, tmdb_id, title, year, poster, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) \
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
}

type ProgressRow = (String, Option<i64>, Option<i64>, i64, i64, bool, i64);

/// The movie's row, or every episode row of the show. TMDB numbers movies and shows apart, so
/// the kind is part of the key.
pub async fn progress_for(
    pool: &SqlitePool,
    kind: TitleKind,
    tmdb: u64,
) -> AppResult<Vec<Progress>> {
    let rows: Vec<ProgressRow> = sqlx::query_as(
        "SELECT media_id, season, episode, position_ms, duration_ms, watched, updated_at FROM title_progress \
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
            |(media_id, season, episode, position_ms, duration_ms, watched, updated_at)| Progress {
                media_id,
                season: season.and_then(|s| u32::try_from(s).ok()),
                episode: episode.and_then(|e| u32::try_from(e).ok()),
                position_ms,
                duration_ms,
                watched,
                updated_at,
            },
        )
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
fn progress_key(id: TitleId) -> AppResult<(&'static str, u64, Option<u32>, Option<u32>)> {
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

/// Saves where playback got to. Past 90% it also counts as watched, and stays watched when the
/// title is played again from the start. Returns whether it is watched now.
pub async fn save_progress(
    pool: &SqlitePool,
    id: TitleId,
    position_ms: i64,
    duration_ms: i64,
    now: i64,
) -> AppResult<bool> {
    if !(1..=MAX_DURATION_MS).contains(&duration_ms) || !(0..=duration_ms).contains(&position_ms) {
        return Err(AppError::Validation("Invalid playback position".into()));
    }
    let (kind, tmdb, season, episode) = progress_key(id)?;
    #[allow(clippy::cast_precision_loss)]
    let finished = position_ms as f64 >= duration_ms as f64 * WATCHED_SHARE;
    let watched: bool = sqlx::query_scalar(
        "INSERT INTO title_progress (media_id, kind, tmdb_id, season, episode, position_ms, duration_ms, watched, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(media_id) DO UPDATE SET position_ms = excluded.position_ms, duration_ms = excluded.duration_ms, \
         watched = MAX(title_progress.watched, excluded.watched), updated_at = excluded.updated_at \
         RETURNING watched",
    )
    .bind(id.to_string())
    .bind(kind)
    .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
    .bind(season.map(i64::from))
    .bind(episode.map(i64::from))
    .bind(position_ms)
    .bind(duration_ms)
    .bind(finished)
    .bind(now)
    .fetch_one(pool)
    .await?;
    Ok(watched)
}

/// Marks movies or episodes watched, or forgets them, in one transaction.
pub async fn set_watched(
    pool: &SqlitePool,
    ids: &[TitleId],
    watched: bool,
    now: i64,
) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for id in ids {
        let (kind, tmdb, season, episode) = progress_key(*id)?;
        let media_id = id.to_string();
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
        LibraryEntry {
            id: "title:m603".into(),
            kind: TitleKind::Movie,
            tmdb: 603,
            title: "The Matrix".into(),
            year: Some(1999),
            poster: None,
            added_at: 0,
        }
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
        set_watched(&pool, &[e(1), e(2)], true, 5).await.unwrap();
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
        assert!(
            !save_progress(&pool, id, 60_000, 8_160_000, 1)
                .await
                .unwrap()
        );
        assert!(
            save_progress(&pool, id, 7_400_000, 8_160_000, 2)
                .await
                .unwrap()
        );
        // Played again from the start: the position moves, the watched mark stays.
        assert!(save_progress(&pool, id, 1_000, 8_160_000, 3).await.unwrap());
        let rows = progress_for(&pool, TitleKind::Movie, 603).await.unwrap();
        assert_eq!((rows[0].position_ms, rows[0].watched), (1_000, true));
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

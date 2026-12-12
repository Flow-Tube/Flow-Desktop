use crate::errors::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct WatchHistoryRecord {
    pub id: Option<i64>,
    pub video_id: String,
    pub title: String,
    pub channel_name: Option<String>,
    /// Kept when a later write does not know it (the player sends it once details load).
    #[serde(default)]
    pub channel_id: Option<String>,
    pub watch_date: String,
    pub watch_duration_seconds: i64,
    pub total_duration_seconds: Option<i64>,
    #[serde(default)]
    pub is_music: bool,
    /// Watched in the Shorts player or known as a Short elsewhere; a Short stays a Short.
    #[serde(default)]
    pub is_short: bool,
}

impl WatchHistoryRecord {
    /// A Short: flagged as one, or of a Short's known length.
    #[must_use]
    pub fn is_short_video(&self) -> bool {
        self.is_short
            || crate::flow_neuro::scoring::is_known_short(
                self.total_duration_seconds
                    .and_then(|seconds| u64::try_from(seconds).ok()),
            )
    }
}

pub async fn upsert_watch_record(pool: &SqlitePool, record: &WatchHistoryRecord) -> AppResult<()> {
    // Check if record already exists for this video_id
    let existing = sqlx::query("SELECT id FROM watch_history WHERE video_id = ? LIMIT 1")
        .bind(&record.video_id)
        .fetch_optional(pool)
        .await
        .map_err(AppError::from)?;

    if let Some(row) = existing {
        let id: i64 = sqlx::Row::get(&row, 0);
        // Clearing the sync stamp makes it follow the new watch time, so a re-watch beats a
        // deletion synced from another device before it. A song's row keeps its longest listen:
        // a short replay or a skip must not wipe out a full play recorded earlier.
        sqlx::query(
            "UPDATE watch_history SET
                title = ?,
                channel_name = ?,
                channel_id = COALESCE(?, channel_id),
                watch_date = ?,
                watch_duration_seconds = CASE WHEN ? AND is_music
                    THEN MAX(watch_duration_seconds, ?) ELSE ? END,
                total_duration_seconds = ?,
                is_music = ?,
                is_short = is_short OR ?,
                updated_hlc = NULL
             WHERE id = ?",
        )
        .bind(&record.title)
        .bind(&record.channel_name)
        .bind(&record.channel_id)
        .bind(&record.watch_date)
        .bind(record.is_music)
        .bind(record.watch_duration_seconds)
        .bind(record.watch_duration_seconds)
        .bind(record.total_duration_seconds)
        .bind(record.is_music)
        .bind(record.is_short)
        .bind(id)
        .execute(pool)
        .await
        .map_err(AppError::from)?;
    } else {
        sqlx::query(
            "INSERT INTO watch_history (video_id, title, channel_name, channel_id, watch_date, watch_duration_seconds, total_duration_seconds, is_music, is_short)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .bind(&record.video_id)
        .bind(&record.title)
        .bind(&record.channel_name)
        .bind(&record.channel_id)
        .bind(&record.watch_date)
        .bind(record.watch_duration_seconds)
        .bind(record.total_duration_seconds)
        .bind(record.is_music)
        .bind(record.is_short)
        .execute(pool)
        .await
        .map_err(AppError::from)?;
    }

    Ok(())
}

pub async fn upsert_watch_records_bulk(
    pool: &SqlitePool,
    records: &[WatchHistoryRecord],
) -> AppResult<()> {
    if records.is_empty() {
        return Ok(());
    }

    let mut tx = pool.begin().await.map_err(AppError::from)?;

    for record in records {
        let existing = sqlx::query("SELECT id FROM watch_history WHERE video_id = ? LIMIT 1")
            .bind(&record.video_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(AppError::from)?;

        if let Some(row) = existing {
            let id: i64 = sqlx::Row::get(&row, 0);
            sqlx::query(
                "UPDATE watch_history SET
                    title = ?,
                    channel_name = ?,
                    channel_id = COALESCE(?, channel_id),
                    watch_date = ?,
                    watch_duration_seconds = ?,
                    total_duration_seconds = ?,
                    is_music = ?,
                    is_short = is_short OR ?,
                    updated_hlc = NULL
                 WHERE id = ?",
            )
            .bind(&record.title)
            .bind(&record.channel_name)
            .bind(&record.channel_id)
            .bind(&record.watch_date)
            .bind(record.watch_duration_seconds)
            .bind(record.total_duration_seconds)
            .bind(record.is_music)
            .bind(record.is_short)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::from)?;
        } else {
            sqlx::query(
                "INSERT INTO watch_history (video_id, title, channel_name, channel_id, watch_date, watch_duration_seconds, total_duration_seconds, is_music, is_short)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )
            .bind(&record.video_id)
            .bind(&record.title)
            .bind(&record.channel_name)
            .bind(&record.channel_id)
            .bind(&record.watch_date)
            .bind(record.watch_duration_seconds)
            .bind(record.total_duration_seconds)
            .bind(record.is_music)
            .bind(record.is_short)
            .execute(&mut *tx)
            .await
            .map_err(AppError::from)?;
        }
    }

    tx.commit().await.map_err(AppError::from)?;

    Ok(())
}

pub async fn get_watch_history(
    pool: &SqlitePool,
    limit: i64,
    offset: i64,
) -> AppResult<Vec<WatchHistoryRecord>> {
    get_filtered_watch_history(pool, limit, offset, true, true).await
}

/// Returns watch history filtered in SQLite so disabled content types never cross IPC.
pub async fn get_filtered_watch_history(
    pool: &SqlitePool,
    limit: i64,
    offset: i64,
    include_shorts: bool,
    include_music: bool,
) -> AppResult<Vec<WatchHistoryRecord>> {
    let records = sqlx::query_as::<_, WatchHistoryRecord>(
        "SELECT id, video_id, title, channel_name, channel_id, watch_date, watch_duration_seconds, total_duration_seconds, is_music, is_short
         FROM watch_history
         WHERE (? OR is_short = 0) AND (? OR is_music = 0)
         ORDER BY watch_date DESC, created_at DESC
         LIMIT ? OFFSET ?",
    )
    .bind(include_shorts)
    .bind(include_music)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await
    .map_err(AppError::from)?;

    Ok(records)
}

/// How far each video was watched, as (video id, seconds watched, length): what every card's
/// progress bar reads. Songs, Shorts and rows under 3% are left out here so a long history
/// stays a small reply.
pub async fn watch_progress(pool: &SqlitePool) -> AppResult<Vec<(String, i64, i64)>> {
    sqlx::query_as::<_, (String, i64, i64)>(
        "SELECT video_id, watch_duration_seconds, total_duration_seconds FROM watch_history
         WHERE is_music = 0 AND is_short = 0
           AND total_duration_seconds > 0
           AND watch_duration_seconds * 100 >= total_duration_seconds * 3",
    )
    .fetch_all(pool)
    .await
    .map_err(AppError::from)
}

/// Titles of the latest videos watched, songs left out, newest first.
pub async fn recent_video_titles(pool: &SqlitePool, limit: i64) -> AppResult<Vec<String>> {
    sqlx::query_scalar::<_, String>(
        "SELECT title FROM watch_history WHERE is_music = 0 ORDER BY watch_date DESC, created_at DESC LIMIT ?",
    )
    .bind(limit)
    .fetch_all(pool)
    .await
    .map_err(AppError::from)
}

/// Channel names from the watch history, each channel's latest spelling.
pub async fn channel_names(pool: &SqlitePool) -> AppResult<Vec<(String, String)>> {
    sqlx::query_as::<_, (String, String)>(
        "SELECT channel_id, channel_name FROM watch_history \
         WHERE channel_id IS NOT NULL AND channel_id != '' AND channel_name IS NOT NULL AND channel_name != '' \
         GROUP BY channel_id HAVING watch_date = MAX(watch_date)",
    )
    .fetch_all(pool)
    .await
    .map_err(AppError::from)
}

pub async fn get_music_history(
    pool: &SqlitePool,
    limit: i64,
    offset: i64,
) -> AppResult<Vec<WatchHistoryRecord>> {
    let records = sqlx::query_as::<_, WatchHistoryRecord>(
        "SELECT id, video_id, title, channel_name, channel_id, watch_date, watch_duration_seconds, total_duration_seconds, is_music, is_short
         FROM watch_history
         WHERE is_music = 1
         ORDER BY watch_date DESC, created_at DESC
         LIMIT ? OFFSET ?"
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await
    .map_err(AppError::from)?;

    Ok(records)
}

#[allow(dead_code)]
pub async fn get_watch_record(
    pool: &SqlitePool,
    video_id: &str,
) -> AppResult<Option<WatchHistoryRecord>> {
    let record = sqlx::query_as::<_, WatchHistoryRecord>(
        "SELECT id, video_id, title, channel_name, channel_id, watch_date, watch_duration_seconds, total_duration_seconds, is_music, is_short
         FROM watch_history
         WHERE video_id = ?
         LIMIT 1"
    )
    .bind(video_id)
    .fetch_optional(pool)
    .await
    .map_err(AppError::from)?;

    Ok(record)
}

/// The rows for `video_ids` that exist.
pub async fn get_watch_records(
    pool: &SqlitePool,
    video_ids: &[String],
) -> AppResult<Vec<WatchHistoryRecord>> {
    let mut records = Vec::new();
    // SQLite limits how many values one statement can bind.
    for chunk in video_ids.chunks(500) {
        let mut query = QueryBuilder::<Sqlite>::new(
            "SELECT id, video_id, title, channel_name, channel_id, watch_date, watch_duration_seconds, total_duration_seconds, is_music, is_short
             FROM watch_history
             WHERE video_id IN (",
        );
        let mut ids = query.separated(", ");
        for id in chunk {
            ids.push_bind(id);
        }
        query.push(")");
        records.extend(
            query
                .build_query_as::<WatchHistoryRecord>()
                .fetch_all(pool)
                .await
                .map_err(AppError::from)?,
        );
    }
    Ok(records)
}

/// The years anything was watched in, newest first.
pub async fn watch_history_years(pool: &SqlitePool) -> AppResult<Vec<i64>> {
    sqlx::query_scalar(
        "SELECT DISTINCT CAST(strftime('%Y', watch_date) AS INTEGER) AS year
         FROM watch_history
         WHERE strftime('%Y', watch_date) IS NOT NULL
         ORDER BY year DESC",
    )
    .fetch_all(pool)
    .await
    .map_err(AppError::from)
}

/// Videos and songs watched per channel, for the Most watched subscriptions sort. The same count
/// as Flow for Android's `watchedCountByChannel`: one row per video, local files left out.
pub async fn watched_count_by_channel(pool: &SqlitePool) -> AppResult<Vec<(String, i64)>> {
    sqlx::query_as::<_, (String, i64)>(
        "SELECT channel_id, COUNT(*) FROM watch_history \
         WHERE channel_id IS NOT NULL AND channel_id != '' GROUP BY channel_id",
    )
    .fetch_all(pool)
    .await
    .map_err(AppError::from)
}

pub async fn short_video_ids(pool: &SqlitePool) -> AppResult<Vec<String>> {
    sqlx::query_scalar("SELECT video_id FROM watch_history WHERE is_short")
        .fetch_all(pool)
        .await
        .map_err(AppError::from)
}

pub async fn delete_short_watch_records(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("DELETE FROM watch_history WHERE is_short")
        .execute(pool)
        .await
        .map_err(AppError::from)?;

    Ok(())
}

pub async fn delete_watch_record(pool: &SqlitePool, video_id: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM watch_history WHERE video_id = ?")
        .bind(video_id)
        .execute(pool)
        .await
        .map_err(AppError::from)?;

    Ok(())
}

/// Deletes the rows of `video_ids` that were only imported, never played here: no time watched and
/// no length known. Returns how many went.
pub async fn delete_unplayed_watch_records(
    pool: &SqlitePool,
    video_ids: &[String],
) -> AppResult<u64> {
    // Below SQLite's bound-variable limit.
    const BATCH: usize = 500;
    let mut removed = 0;
    for batch in video_ids.chunks(BATCH) {
        let mut query = QueryBuilder::<Sqlite>::new(
            "DELETE FROM watch_history WHERE watch_duration_seconds = 0 \
             AND COALESCE(total_duration_seconds, 0) = 0 AND video_id IN (",
        );
        let mut ids = query.separated(", ");
        for id in batch {
            ids.push_bind(id);
        }
        ids.push_unseparated(")");
        removed += query
            .build()
            .execute(pool)
            .await
            .map_err(AppError::from)?
            .rows_affected();
    }
    Ok(removed)
}

pub async fn clear_watch_history(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("DELETE FROM watch_history")
        .execute(pool)
        .await
        .map_err(AppError::from)?;

    Ok(())
}

#[cfg(test)]
mod channel_tests {
    use super::*;

    fn record(channel_id: Option<&str>, seconds: i64) -> WatchHistoryRecord {
        WatchHistoryRecord {
            id: None,
            video_id: "v1".into(),
            title: "A video".into(),
            channel_name: Some("A channel".into()),
            channel_id: channel_id.map(String::from),
            watch_date: "2026-10-21T10:00:00Z".into(),
            watch_duration_seconds: seconds,
            total_duration_seconds: Some(600),
            is_music: false,
            is_short: false,
        }
    }

    #[tokio::test]
    async fn the_channel_of_a_watch_is_kept_across_writes() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        upsert_watch_record(&pool, &record(Some("UC1"), 10))
            .await
            .unwrap();
        upsert_watch_record(&pool, &record(None, 20)).await.unwrap();
        let history = get_watch_history(&pool, 10, 0).await.unwrap();
        assert_eq!(history[0].channel_id.as_deref(), Some("UC1"));
        assert_eq!(history[0].watch_duration_seconds, 20);
    }

    #[tokio::test]
    async fn a_song_keeps_its_longest_listen_and_a_video_its_latest_watch() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let song = |seconds| WatchHistoryRecord {
            video_id: "song".into(),
            is_music: true,
            ..record(None, seconds)
        };
        upsert_watch_record(&pool, &song(190)).await.unwrap();
        upsert_watch_record(&pool, &song(2)).await.unwrap();
        upsert_watch_record(&pool, &record(None, 300))
            .await
            .unwrap();
        upsert_watch_record(&pool, &record(None, 40)).await.unwrap();

        let history = get_watch_history(&pool, 10, 0).await.unwrap();
        let seconds = |id: &str| {
            history
                .iter()
                .find(|row| row.video_id == id)
                .unwrap()
                .watch_duration_seconds
        };
        assert_eq!(seconds("song"), 190);
        assert_eq!(seconds("v1"), 40);
    }

    #[tokio::test]
    async fn a_short_stays_a_short_whatever_writes_it_next() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let short = WatchHistoryRecord {
            total_duration_seconds: Some(150),
            is_short: true,
            ..record(Some("UC1"), 40)
        };
        upsert_watch_record(&pool, &short).await.unwrap();
        upsert_watch_record(
            &pool,
            &WatchHistoryRecord {
                total_duration_seconds: Some(150),
                ..record(Some("UC1"), 90)
            },
        )
        .await
        .unwrap();
        let history = get_watch_history(&pool, 10, 0).await.unwrap();
        assert!(history[0].is_short);
        assert!(history[0].is_short_video());
    }
}

#[cfg(test)]
mod shorts_and_years_tests {
    use super::*;

    async fn pool() -> SqlitePool {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn record(video_id: &str, watch_date: &str, is_short: bool) -> WatchHistoryRecord {
        WatchHistoryRecord {
            id: None,
            video_id: video_id.into(),
            title: video_id.into(),
            channel_name: None,
            channel_id: None,
            watch_date: watch_date.into(),
            watch_duration_seconds: 10,
            total_duration_seconds: Some(20),
            is_music: false,
            is_short,
        }
    }

    #[tokio::test]
    async fn watch_progress_leaves_out_songs_shorts_and_barely_started_videos() {
        let pool = pool().await;
        let row = |id: &str, watched: i64, total: Option<i64>| WatchHistoryRecord {
            watch_duration_seconds: watched,
            total_duration_seconds: total,
            ..record(id, "2026-11-12T10:00:00Z", false)
        };
        for record in [
            row("half", 300, Some(600)),
            row("three_percent", 18, Some(600)),
            row("two_percent", 12, Some(600)),
            row("no_length", 40, None),
            row("live", 40, Some(0)),
            WatchHistoryRecord {
                is_music: true,
                ..row("song", 200, Some(200))
            },
            WatchHistoryRecord {
                is_short: true,
                ..row("short", 30, Some(40))
            },
        ] {
            upsert_watch_record(&pool, &record).await.unwrap();
        }
        let mut progress = watch_progress(&pool).await.unwrap();
        progress.sort();
        assert_eq!(
            progress,
            vec![
                ("half".to_string(), 300, 600),
                ("three_percent".to_string(), 18, 600)
            ]
        );
    }

    #[tokio::test]
    async fn counts_watched_videos_per_channel() {
        let pool = pool().await;
        let row = |id: &str, channel: Option<&str>| WatchHistoryRecord {
            channel_id: channel.map(str::to_string),
            ..record(id, "2026-11-12T10:00:00Z", false)
        };
        for record in [
            row("a1", Some("UCa")),
            row("a2", Some("UCa")),
            row("a1", Some("UCa")),
            row("b1", Some("UCb")),
            row("local", None),
        ] {
            upsert_watch_record(&pool, &record).await.unwrap();
        }
        let mut counts = watched_count_by_channel(&pool).await.unwrap();
        counts.sort();
        assert_eq!(counts, vec![("UCa".to_string(), 2), ("UCb".to_string(), 1)]);
    }

    #[tokio::test]
    async fn lists_the_years_newest_first() {
        let pool = pool().await;
        for (id, date) in [
            ("a", "2024-05-01T10:00:00Z"),
            ("b", "2026-01-01T10:00:00.000Z"),
            ("c", "2024-12-31T10:00:00Z"),
        ] {
            upsert_watch_record(&pool, &record(id, date, false))
                .await
                .unwrap();
        }
        assert_eq!(watch_history_years(&pool).await.unwrap(), vec![2026, 2024]);
    }

    #[tokio::test]
    async fn only_rows_never_played_here_are_deleted_as_unplayed() {
        let pool = pool().await;
        let row = |id: &str, watched: i64, total: Option<i64>| WatchHistoryRecord {
            watch_duration_seconds: watched,
            total_duration_seconds: total,
            ..record(id, "2026-11-12T10:00:00Z", false)
        };
        for record in [
            row("imported", 0, None),
            row("opened", 0, Some(30)),
            row("played", 12, Some(30)),
            row("kept", 0, None),
        ] {
            upsert_watch_record(&pool, &record).await.unwrap();
        }
        let ids = ["imported", "opened", "played", "missing"].map(String::from);
        assert_eq!(delete_unplayed_watch_records(&pool, &ids).await.unwrap(), 1);
        let mut left: Vec<String> = get_watch_history(&pool, 10, 0)
            .await
            .unwrap()
            .into_iter()
            .map(|row| row.video_id)
            .collect();
        left.sort();
        assert_eq!(left, ["kept", "opened", "played"]);
    }

    #[tokio::test]
    async fn deleting_shorts_keeps_other_videos() {
        let pool = pool().await;
        upsert_watch_record(&pool, &record("short", "2026-01-01T10:00:00Z", true))
            .await
            .unwrap();
        upsert_watch_record(&pool, &record("video", "2026-01-01T10:00:00Z", false))
            .await
            .unwrap();
        assert_eq!(short_video_ids(&pool).await.unwrap(), vec!["short"]);
        delete_short_watch_records(&pool).await.unwrap();
        let left = get_watch_history(&pool, 10, 0).await.unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].video_id, "video");
    }

    #[tokio::test]
    async fn finds_rows_by_id() {
        let pool = pool().await;
        upsert_watch_record(&pool, &record("a", "2026-01-01T10:00:00Z", false))
            .await
            .unwrap();
        let found = get_watch_records(&pool, &["a".to_string(), "missing".to_string()])
            .await
            .unwrap();
        assert_eq!(found.len(), 1);
    }

    #[tokio::test]
    async fn filters_shorts_and_music_in_sql() {
        let pool = pool().await;
        let mut music = record("song", "2026-01-01T10:00:00Z", false);
        music.is_music = true;
        upsert_watch_record(&pool, &music).await.unwrap();
        upsert_watch_record(&pool, &record("short", "2026-01-01T10:00:00Z", true))
            .await
            .unwrap();
        upsert_watch_record(&pool, &record("video", "2026-01-01T10:00:00Z", false))
            .await
            .unwrap();

        let no_shorts: Vec<String> = get_filtered_watch_history(&pool, 10, 0, false, true)
            .await
            .unwrap()
            .into_iter()
            .map(|r| r.video_id)
            .collect();
        assert!(!no_shorts.contains(&"short".to_string()));
        assert!(no_shorts.contains(&"song".to_string()));
        assert!(no_shorts.contains(&"video".to_string()));

        let only_videos: Vec<String> = get_filtered_watch_history(&pool, 10, 0, false, false)
            .await
            .unwrap()
            .into_iter()
            .map(|r| r.video_id)
            .collect();
        assert_eq!(only_videos, vec!["video"]);
    }
}

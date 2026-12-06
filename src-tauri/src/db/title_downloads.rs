//! Saved movies and episodes (`title_downloads`) and the downloads still running or waiting
//! (`title_download_jobs`). Both belong to the install, so every function reads Default's
//! database through `db::device::pool`.

use serde::Serialize;
use sqlx::SqlitePool;

use crate::errors::AppResult;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TitleDownload {
    pub media_id: String,
    pub kind: String,
    pub tmdb_id: i64,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub title: String,
    pub episode_name: Option<String>,
    pub year: Option<i64>,
    pub file_path: String,
    pub layout: String,
    pub container: String,
    pub size_bytes: i64,
    pub duration_ms: i64,
    pub height: Option<i64>,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub audio_lang: Option<String>,
    pub subtitles_json: String,
    pub source: String,
    pub poster_path: Option<String>,
    pub still_path: Option<String>,
    pub details_json: String,
    pub skips_json: String,
    pub created_at: i64,
}

macro_rules! columns {
    () => {
        "media_id, kind, tmdb_id, season, episode, title, episode_name, year, file_path, layout, \
         container, size_bytes, duration_ms, height, video_codec, audio_codec, audio_lang, \
         subtitles_json, source, poster_path, still_path, details_json, skips_json, created_at"
    };
}

pub async fn list(pool: &SqlitePool) -> AppResult<Vec<TitleDownload>> {
    let pool = crate::db::device::pool(pool);
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM title_downloads ORDER BY created_at DESC"
    ))
    .fetch_all(pool)
    .await?)
}

pub async fn get(pool: &SqlitePool, media_id: &str) -> AppResult<Option<TitleDownload>> {
    let pool = crate::db::device::pool(pool);
    Ok(sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM title_downloads WHERE media_id = ?"
    ))
    .bind(media_id)
    .fetch_optional(pool)
    .await?)
}

/// Records a finished download, replacing an earlier one of the same movie or episode.
pub async fn upsert(pool: &SqlitePool, row: &TitleDownload) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query(concat!(
        "INSERT OR REPLACE INTO title_downloads (",
        columns!(),
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ))
    .bind(&row.media_id)
    .bind(&row.kind)
    .bind(row.tmdb_id)
    .bind(row.season)
    .bind(row.episode)
    .bind(&row.title)
    .bind(&row.episode_name)
    .bind(row.year)
    .bind(&row.file_path)
    .bind(&row.layout)
    .bind(&row.container)
    .bind(row.size_bytes)
    .bind(row.duration_ms)
    .bind(row.height)
    .bind(&row.video_codec)
    .bind(&row.audio_codec)
    .bind(&row.audio_lang)
    .bind(&row.subtitles_json)
    .bind(&row.source)
    .bind(&row.poster_path)
    .bind(&row.still_path)
    .bind(&row.details_json)
    .bind(&row.skips_json)
    .bind(row.created_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete(pool: &SqlitePool, media_id: &str) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query("DELETE FROM title_downloads WHERE media_id = ?")
        .bind(media_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Movies and episodes this profile marked watched before `cutoff_ms`. Progress belongs to the
/// profile, so this reads the profile's own database.
pub async fn watched_before(profile_pool: &SqlitePool, cutoff_ms: i64) -> AppResult<Vec<String>> {
    Ok(sqlx::query_scalar(
        "SELECT media_id FROM title_progress WHERE watched = 1 AND updated_at < ?",
    )
    .bind(cutoff_ms)
    .fetch_all(profile_pool)
    .await?)
}

#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct JobRow {
    pub id: String,
    pub media_id: String,
    pub request_json: String,
    pub file_path: String,
    pub status: String,
    pub error: Option<String>,
    pub state_json: Option<String>,
}

pub async fn jobs(pool: &SqlitePool) -> AppResult<Vec<JobRow>> {
    let pool = crate::db::device::pool(pool);
    Ok(sqlx::query_as(
        "SELECT id, media_id, request_json, file_path, status, error, state_json \
         FROM title_download_jobs ORDER BY created_at",
    )
    .fetch_all(pool)
    .await?)
}

/// Adds a job, replacing one for the same movie or episode.
pub async fn insert_job(
    pool: &SqlitePool,
    id: &str,
    media_id: &str,
    request_json: &str,
    file_path: &str,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query(
        "INSERT OR REPLACE INTO title_download_jobs \
         (id, media_id, request_json, file_path, status, error, state_json, created_at, updated_at) \
         VALUES (?, ?, ?, ?, 'queued', NULL, NULL, ?, ?)",
    )
    .bind(id)
    .bind(media_id)
    .bind(request_json)
    .bind(file_path)
    .bind(now)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn set_job_status(
    pool: &SqlitePool,
    id: &str,
    status: &str,
    error: Option<&str>,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query(
        "UPDATE title_download_jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?",
    )
    .bind(status)
    .bind(error)
    .bind(now)
    .bind(id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Saves how far a job's file got, after the bytes it describes are on disk.
pub async fn set_job_state(
    pool: &SqlitePool,
    id: &str,
    state_json: Option<&str>,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query("UPDATE title_download_jobs SET state_json = ?, updated_at = ? WHERE id = ?")
        .bind(state_json)
        .bind(now)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Keeps what was asked for in step with a job, e.g. the provider it settled on.
pub async fn set_job_request(pool: &SqlitePool, id: &str, request_json: &str) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query("UPDATE title_download_jobs SET request_json = ? WHERE id = ?")
        .bind(request_json)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn delete_job(pool: &SqlitePool, id: &str) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query("DELETE FROM title_download_jobs WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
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

    fn row(media_id: &str, created_at: i64) -> TitleDownload {
        TitleDownload {
            media_id: media_id.into(),
            kind: "episode".into(),
            tmdb_id: 95396,
            season: Some(1),
            episode: Some(3),
            title: "Severance".into(),
            episode_name: Some("In Perpetuity".into()),
            year: Some(2022),
            file_path: "/tmp/a.mp4".into(),
            layout: "fragmented".into(),
            container: "mp4".into(),
            size_bytes: 10,
            duration_ms: 3_600_000,
            height: Some(1080),
            video_codec: Some("h264".into()),
            audio_codec: Some("aac".into()),
            audio_lang: Some("en".into()),
            subtitles_json: "[]".into(),
            source: "Test".into(),
            poster_path: None,
            still_path: None,
            details_json: "{}".into(),
            skips_json: "[]".into(),
            created_at,
        }
    }

    #[tokio::test]
    async fn a_download_is_kept_once_per_title_and_listed_newest_first() {
        let pool = pool().await;
        upsert(&pool, &row("title:e95396:1:3", 1)).await.unwrap();
        upsert(&pool, &row("title:e95396:1:4", 2)).await.unwrap();
        upsert(&pool, &row("title:e95396:1:3", 3)).await.unwrap();
        let listed = list(&pool).await.unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].media_id, "title:e95396:1:3");
        delete(&pool, "title:e95396:1:3").await.unwrap();
        assert!(get(&pool, "title:e95396:1:3").await.unwrap().is_none());
    }

    #[tokio::test]
    async fn jobs_keep_their_status_and_state() {
        let pool = pool().await;
        insert_job(&pool, "a", "title:m1", "{}", "/tmp/a.flowpart", 1)
            .await
            .unwrap();
        set_job_state(&pool, "a", Some("{\"written\":5}"), 2)
            .await
            .unwrap();
        set_job_status(&pool, "a", "paused", None, 3).await.unwrap();
        let rows = jobs(&pool).await.unwrap();
        assert_eq!(rows[0].status, "paused");
        assert_eq!(rows[0].state_json.as_deref(), Some("{\"written\":5}"));
        // A new download of the same title replaces the old job.
        insert_job(&pool, "b", "title:m1", "{}", "/tmp/b.flowpart", 4)
            .await
            .unwrap();
        let rows = jobs(&pool).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "b");
        delete_job(&pool, "b").await.unwrap();
        assert!(jobs(&pool).await.unwrap().is_empty());
    }
}

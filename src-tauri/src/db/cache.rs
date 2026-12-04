use crate::errors::{AppError, AppResult};
use crate::models::video::VideoSummary;
use sqlx::SqlitePool;

#[allow(dead_code)]
pub async fn cache_video_summary(
    pool: &SqlitePool,
    video: &VideoSummary,
    expires_in_seconds: i64,
) -> AppResult<()> {
    let duration_secs = video.duration_seconds.map(|d| d as i64);

    // Calculate expiration timestamp using SQLite string formatting
    sqlx::query(
        "INSERT INTO video_cache (video_id, title, channel_name, thumbnail_url, duration_seconds, description, cached_at, expires_at)
         VALUES (?, ?, ?, ?, ?, NULL, CURRENT_TIMESTAMP, datetime('now', '+' || ? || ' seconds'))
         ON CONFLICT(video_id) DO UPDATE SET
            title = excluded.title,
            channel_name = excluded.channel_name,
            thumbnail_url = excluded.thumbnail_url,
            duration_seconds = excluded.duration_seconds,
            cached_at = CURRENT_TIMESTAMP,
            expires_at = excluded.expires_at"
    )
    .bind(&video.id)
    .bind(&video.title)
    .bind(&video.channel_name)
    .bind(&video.thumbnail_url)
    .bind(duration_secs)
    .bind(expires_in_seconds)
    .execute(pool)
    .await
    .map_err(AppError::from)?;

    Ok(())
}

#[allow(dead_code)]
pub async fn get_cached_video_summary(
    pool: &SqlitePool,
    video_id: &str,
) -> AppResult<Option<VideoSummary>> {
    // Delete expired cache items first
    sqlx::query("DELETE FROM video_cache WHERE datetime(expires_at) < datetime('now')")
        .execute(pool)
        .await
        .map_err(AppError::from)?;

    let row = sqlx::query(
        "SELECT video_id, title, channel_name, thumbnail_url, duration_seconds
         FROM video_cache
         WHERE video_id = ? AND datetime(expires_at) >= datetime('now')
         LIMIT 1",
    )
    .bind(video_id)
    .fetch_optional(pool)
    .await
    .map_err(AppError::from)?;

    if let Some(r) = row {
        let id: String = sqlx::Row::get(&r, 0);
        let title: String = sqlx::Row::get(&r, 1);
        let channel_name: Option<String> = sqlx::Row::get(&r, 2);
        let thumbnail_url: Option<String> = sqlx::Row::get(&r, 3);
        let duration_seconds: Option<i64> = sqlx::Row::get(&r, 4);

        Ok(Some(VideoSummary {
            id,
            title,
            channel_name: channel_name.unwrap_or_default(),
            channel_id: None,
            thumbnail_url,
            duration_seconds: duration_seconds.map(|d| d as u64),
            published_text: None,
            view_count_text: None,
            channel_avatar_url: None,
            is_live: false,
            ..Default::default()
        }))
    } else {
        Ok(None)
    }
}

#[allow(dead_code)]
pub async fn clear_cache(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("DELETE FROM video_cache")
        .execute(pool)
        .await
        .map_err(AppError::from)?;

    Ok(())
}

/// A cached `DeArrow` answer. One with no submission is kept for an hour, so a title or thumbnail
/// submitted after a card first asked shows up soon; others are kept for a week.
pub async fn get_cached_dearrow(
    pool: &SqlitePool,
    video_id: &str,
) -> AppResult<Option<crate::api::dearrow::DeArrowOverride>> {
    let row = sqlx::query(
        "SELECT title, thumbnail_url, has_thumbnail_entry, random_time, video_duration
         FROM dearrow_cache
         WHERE video_id = ?
           AND datetime(cached_at) >= datetime('now',
                 CASE WHEN title IS NULL AND has_thumbnail_entry = 0 THEN '-1 hours' ELSE '-7 days' END)
         LIMIT 1",
    )
    .bind(video_id)
    .fetch_optional(pool)
    .await
    .map_err(AppError::from)?;

    Ok(row.map(|r| crate::api::dearrow::DeArrowOverride {
        title: sqlx::Row::get(&r, 0),
        thumbnail_url: sqlx::Row::get(&r, 1),
        has_thumbnail_entry: sqlx::Row::get(&r, 2),
        random_time: sqlx::Row::get(&r, 3),
        video_duration: sqlx::Row::get(&r, 4),
    }))
}

pub async fn cache_dearrow(
    pool: &SqlitePool,
    video_id: &str,
    answer: &crate::api::dearrow::DeArrowOverride,
) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO dearrow_cache
            (video_id, title, thumbnail_url, has_thumbnail_entry, random_time, video_duration, cached_at)
         VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(video_id) DO UPDATE SET
            title = excluded.title,
            thumbnail_url = excluded.thumbnail_url,
            has_thumbnail_entry = excluded.has_thumbnail_entry,
            random_time = excluded.random_time,
            video_duration = excluded.video_duration,
            cached_at = CURRENT_TIMESTAMP",
    )
    .bind(video_id)
    .bind(&answer.title)
    .bind(&answer.thumbnail_url)
    .bind(answer.has_thumbnail_entry)
    .bind(answer.random_time)
    .bind(answer.video_duration)
    .execute(pool)
    .await
    .map_err(AppError::from)?;

    Ok(())
}

pub async fn cleanup_dearrow_cache(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("DELETE FROM dearrow_cache WHERE datetime(cached_at) < datetime('now', '-7 days')")
        .execute(pool)
        .await
        .map_err(AppError::from)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::dearrow::DeArrowOverride;

    async fn pool() -> SqlitePool {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn frame_only() -> DeArrowOverride {
        DeArrowOverride {
            title: None,
            thumbnail_url: None,
            has_thumbnail_entry: false,
            random_time: Some(0.25),
            video_duration: Some(212.0),
        }
    }

    async fn age(pool: &SqlitePool, video_id: &str, modifier: &str) {
        sqlx::query("UPDATE dearrow_cache SET cached_at = datetime('now', ?) WHERE video_id = ?")
            .bind(modifier)
            .bind(video_id)
            .execute(pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn an_answer_with_only_a_frame_comes_back_whole() {
        let pool = pool().await;
        cache_dearrow(&pool, "dQw4w9WgXcQ", &frame_only())
            .await
            .unwrap();
        assert_eq!(
            get_cached_dearrow(&pool, "dQw4w9WgXcQ").await.unwrap(),
            Some(frame_only())
        );
    }

    #[tokio::test]
    async fn an_answer_with_no_submission_expires_after_an_hour() {
        let pool = pool().await;
        cache_dearrow(&pool, "dQw4w9WgXcQ", &frame_only())
            .await
            .unwrap();
        age(&pool, "dQw4w9WgXcQ", "-2 hours").await;
        assert_eq!(
            get_cached_dearrow(&pool, "dQw4w9WgXcQ").await.unwrap(),
            None
        );
    }

    #[tokio::test]
    async fn a_submitted_answer_is_kept_for_a_week() {
        let pool = pool().await;
        let submitted = DeArrowOverride {
            title: Some("A better title".into()),
            has_thumbnail_entry: true,
            random_time: None,
            ..frame_only()
        };
        cache_dearrow(&pool, "dQw4w9WgXcQ", &submitted)
            .await
            .unwrap();
        age(&pool, "dQw4w9WgXcQ", "-6 days").await;
        assert_eq!(
            get_cached_dearrow(&pool, "dQw4w9WgXcQ").await.unwrap(),
            Some(submitted)
        );
        age(&pool, "dQw4w9WgXcQ", "-8 days").await;
        assert_eq!(
            get_cached_dearrow(&pool, "dQw4w9WgXcQ").await.unwrap(),
            None
        );
    }
}

//! The queues videos were last played in (migration 0065).

use crate::errors::{AppError, AppResult};
use sqlx::SqlitePool;

/// Queues kept, the newest first; Flow for Android keeps as many.
const KEPT_QUEUES: i64 = 20;

/// Saves the queue `key` as it is now, and that `video_id` was last played from it.
pub async fn save(
    pool: &SqlitePool,
    key: &str,
    video_id: &str,
    state: &str,
    saved_at: i64,
) -> AppResult<()> {
    let mut tx = pool.begin().await.map_err(AppError::from)?;
    sqlx::query(
        "INSERT INTO video_queues (key, state, saved_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET state = excluded.state, saved_at = excluded.saved_at",
    )
    .bind(key)
    .bind(state)
    .bind(saved_at)
    .execute(&mut *tx)
    .await
    .map_err(AppError::from)?;
    sqlx::query(
        "INSERT INTO video_queue_videos (video_id, queue_key) VALUES (?, ?)
         ON CONFLICT(video_id) DO UPDATE SET queue_key = excluded.queue_key",
    )
    .bind(video_id)
    .bind(key)
    .execute(&mut *tx)
    .await
    .map_err(AppError::from)?;
    drop_unused(&mut tx).await?;
    tx.commit().await.map_err(AppError::from)
}

/// The queue `video_id` was last played from, or none when it was last played alone.
pub async fn load(pool: &SqlitePool, video_id: &str) -> AppResult<Option<String>> {
    sqlx::query_scalar(
        "SELECT q.state FROM video_queue_videos v JOIN video_queues q ON q.key = v.queue_key
         WHERE v.video_id = ?",
    )
    .bind(video_id)
    .fetch_optional(pool)
    .await
    .map_err(AppError::from)
}

/// Notes that `video_id` was played on its own.
pub async fn forget_video(pool: &SqlitePool, video_id: &str) -> AppResult<()> {
    let mut tx = pool.begin().await.map_err(AppError::from)?;
    sqlx::query("DELETE FROM video_queue_videos WHERE video_id = ?")
        .bind(video_id)
        .execute(&mut *tx)
        .await
        .map_err(AppError::from)?;
    drop_unused(&mut tx).await?;
    tx.commit().await.map_err(AppError::from)
}

pub async fn clear(pool: &SqlitePool) -> AppResult<()> {
    for table in ["video_queue_videos", "video_queues"] {
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table}")))
            .execute(pool)
            .await
            .map_err(AppError::from)?;
    }
    Ok(())
}

/// Drops the queues past the newest [`KEPT_QUEUES`], and those no video points to any more.
async fn drop_unused(tx: &mut sqlx::SqliteConnection) -> AppResult<()> {
    sqlx::query(
        "DELETE FROM video_queue_videos WHERE queue_key NOT IN
         (SELECT key FROM video_queues ORDER BY saved_at DESC, rowid DESC LIMIT ?)",
    )
    .bind(KEPT_QUEUES)
    .execute(&mut *tx)
    .await
    .map_err(AppError::from)?;
    sqlx::query(
        "DELETE FROM video_queues WHERE key NOT IN (SELECT queue_key FROM video_queue_videos)",
    )
    .execute(&mut *tx)
    .await
    .map_err(AppError::from)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::migrate::Migrator;

    static MIGRATOR: Migrator = sqlx::migrate!("./migrations");

    async fn empty_pool() -> SqlitePool {
        sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap()
    }

    async fn pool() -> SqlitePool {
        let pool = empty_pool().await;
        MIGRATOR.run(&pool).await.unwrap();
        pool
    }

    async fn loaded(pool: &SqlitePool, video_id: &str) -> Option<String> {
        load(pool, video_id).await.unwrap()
    }

    #[tokio::test]
    async fn each_video_finds_the_queue_it_was_last_played_from() {
        let pool = pool().await;
        save(&pool, "one", "a", "1", 1).await.unwrap();
        save(&pool, "one", "b", "1b", 2).await.unwrap();
        save(&pool, "two", "c", "2", 3).await.unwrap();
        assert_eq!(loaded(&pool, "a").await.as_deref(), Some("1b"));
        assert_eq!(loaded(&pool, "c").await.as_deref(), Some("2"));
        save(&pool, "two", "a", "2a", 4).await.unwrap();
        assert_eq!(loaded(&pool, "a").await.as_deref(), Some("2a"));
        assert_eq!(loaded(&pool, "b").await.as_deref(), Some("1b"));
        assert_eq!(loaded(&pool, "never played").await, None);
    }

    #[tokio::test]
    async fn a_video_played_alone_loses_its_queue_and_the_others_keep_theirs() {
        let pool = pool().await;
        save(&pool, "one", "a", "1", 1).await.unwrap();
        save(&pool, "one", "b", "1", 2).await.unwrap();
        forget_video(&pool, "a").await.unwrap();
        assert_eq!(loaded(&pool, "a").await, None);
        assert_eq!(loaded(&pool, "b").await.as_deref(), Some("1"));
        forget_video(&pool, "b").await.unwrap();
        let left: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM video_queues")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(left, 0);
    }

    #[tokio::test]
    async fn only_the_newest_queues_are_kept() {
        let pool = pool().await;
        for i in 0..=KEPT_QUEUES {
            let id = i.to_string();
            save(&pool, &id, &id, "{}", i).await.unwrap();
        }
        assert_eq!(loaded(&pool, "0").await, None);
        assert!(loaded(&pool, "1").await.is_some());
        clear(&pool).await.unwrap();
        assert_eq!(loaded(&pool, "1").await, None);
    }

    #[tokio::test]
    async fn the_single_queue_saved_before_is_carried_over() {
        for (state, video, kept) in [
            (r#"{"version":1,"currentVideoId":"a"}"#, "a", true),
            ("not json", "a", false),
        ] {
            let pool = empty_pool().await;
            for migration in MIGRATOR.iter().filter(|migration| migration.version < 65) {
                sqlx::raw_sql(migration.sql.clone())
                    .execute(&pool)
                    .await
                    .unwrap();
            }
            sqlx::query("INSERT INTO video_queue_state (id, state, saved_at) VALUES (1, ?, 5)")
                .bind(state)
                .execute(&pool)
                .await
                .unwrap();
            let next = MIGRATOR
                .iter()
                .find(|migration| migration.version == 65)
                .unwrap();
            sqlx::raw_sql(next.sql.clone())
                .execute(&pool)
                .await
                .unwrap();
            assert_eq!(loaded(&pool, video).await.as_deref(), kept.then_some(state));
        }
    }
}

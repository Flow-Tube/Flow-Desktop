//! The video player's saved queue (migration 0064).

use crate::errors::{AppError, AppResult};
use sqlx::SqlitePool;

pub async fn save(pool: &SqlitePool, state: &str, saved_at: i64) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO video_queue_state (id, state, saved_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET state = excluded.state, saved_at = excluded.saved_at",
    )
    .bind(state)
    .bind(saved_at)
    .execute(pool)
    .await
    .map_err(AppError::from)?;
    Ok(())
}

pub async fn load(pool: &SqlitePool) -> AppResult<Option<String>> {
    sqlx::query_scalar("SELECT state FROM video_queue_state WHERE id = 1")
        .fetch_optional(pool)
        .await
        .map_err(AppError::from)
}

pub async fn clear(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("DELETE FROM video_queue_state")
        .execute(pool)
        .await
        .map_err(AppError::from)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_queue_keeps_only_its_latest_state() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        assert_eq!(load(&pool).await.unwrap(), None);
        save(&pool, r#"{"v":1}"#, 1).await.unwrap();
        save(&pool, r#"{"v":2}"#, 2).await.unwrap();
        assert_eq!(load(&pool).await.unwrap().as_deref(), Some(r#"{"v":2}"#));
        clear(&pool).await.unwrap();
        assert_eq!(load(&pool).await.unwrap(), None);
    }
}

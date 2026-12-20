//! Lyrics the user wrote, edited or synced, one LRC text per song.

use sqlx::SqlitePool;

use crate::errors::AppResult;

/// The song's own lyrics, if the user saved some.
pub async fn get(pool: &SqlitePool, video_id: &str) -> AppResult<Option<String>> {
    Ok(
        sqlx::query_scalar("SELECT lrc FROM own_lyrics WHERE video_id = ?")
            .bind(video_id)
            .fetch_optional(pool)
            .await?,
    )
}

/// Saves the song's own lyrics, replacing any saved before.
pub async fn put(pool: &SqlitePool, video_id: &str, lrc: &str, now_ms: i64) -> AppResult<()> {
    sqlx::query("INSERT OR REPLACE INTO own_lyrics (video_id, lrc, updated_at) VALUES (?, ?, ?)")
        .bind(video_id)
        .bind(lrc)
        .bind(now_ms)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn delete(pool: &SqlitePool, video_id: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM own_lyrics WHERE video_id = ?")
        .bind(video_id)
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn own_lyrics_are_saved_replaced_and_deleted() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        assert_eq!(get(&pool, "dQw4w9WgXcQ").await.unwrap(), None);
        put(&pool, "dQw4w9WgXcQ", "[00:01.00]First", 1)
            .await
            .unwrap();
        put(&pool, "dQw4w9WgXcQ", "[00:01.00]Second", 2)
            .await
            .unwrap();
        assert_eq!(
            get(&pool, "dQw4w9WgXcQ").await.unwrap().as_deref(),
            Some("[00:01.00]Second")
        );
        delete(&pool, "dQw4w9WgXcQ").await.unwrap();
        assert_eq!(get(&pool, "dQw4w9WgXcQ").await.unwrap(), None);
    }
}

//! Posters the viewer picked for movies and shows, in the active profile's database. On this
//! computer only: never synced and not in backups.

use sqlx::SqlitePool;

use crate::errors::AppResult;
use crate::titles::model::TitleKind;

/// Every picked poster as (kind, TMDB id, TMDB image path).
pub async fn all(pool: &SqlitePool) -> AppResult<Vec<(TitleKind, u64, String)>> {
    let rows: Vec<(String, i64, String)> =
        sqlx::query_as("SELECT kind, tmdb_id, file_path FROM title_poster_choice")
            .fetch_all(pool)
            .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(kind, tmdb, path)| {
            let kind = match kind.as_str() {
                "movie" => TitleKind::Movie,
                "tv" => TitleKind::Tv,
                _ => return None,
            };
            Some((kind, u64::try_from(tmdb).ok()?, path))
        })
        .collect())
}

/// Picks `path` for the title, or goes back to TMDB's poster when it is `None`.
pub async fn set(
    pool: &SqlitePool,
    kind: TitleKind,
    tmdb: u64,
    path: Option<&str>,
    now: i64,
) -> AppResult<()> {
    let tmdb = i64::try_from(tmdb).unwrap_or(i64::MAX);
    match path {
        Some(path) => {
            sqlx::query(
                "INSERT INTO title_poster_choice (kind, tmdb_id, file_path, updated_at) VALUES (?, ?, ?, ?)
                 ON CONFLICT (kind, tmdb_id) DO UPDATE SET file_path = excluded.file_path, updated_at = excluded.updated_at",
            )
            .bind(kind.as_str())
            .bind(tmdb)
            .bind(path)
            .bind(now)
            .execute(pool)
            .await?;
        }
        None => {
            sqlx::query("DELETE FROM title_poster_choice WHERE kind = ? AND tmdb_id = ?")
                .bind(kind.as_str())
                .bind(tmdb)
                .execute(pool)
                .await?;
        }
    }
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

    #[tokio::test]
    async fn a_pick_replaces_the_last_and_reset_removes_it() {
        let pool = pool().await;
        set(&pool, TitleKind::Movie, 603, Some("/a.jpg"), 1)
            .await
            .unwrap();
        set(&pool, TitleKind::Movie, 603, Some("/b.jpg"), 2)
            .await
            .unwrap();
        set(&pool, TitleKind::Tv, 603, Some("/c.jpg"), 3)
            .await
            .unwrap();
        let mut picked = all(&pool).await.unwrap();
        picked.sort_by_key(|(kind, _, _)| kind.as_str());
        assert_eq!(
            picked,
            [
                (TitleKind::Movie, 603, "/b.jpg".to_string()),
                (TitleKind::Tv, 603, "/c.jpg".to_string())
            ]
        );
        set(&pool, TitleKind::Movie, 603, None, 4).await.unwrap();
        assert_eq!(all(&pool).await.unwrap().len(), 1);
    }
}

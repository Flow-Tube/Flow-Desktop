//! Stremio add-ons added as Movies & TV sources (`stremio_addon`). They belong to the install, so
//! every function reads Default's database through `db::device::pool`.

use sqlx::SqlitePool;

use crate::errors::AppResult;
use crate::media_ext::stremio::AddonInfo;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AddonRow {
    pub info: AddonInfo,
    /// The add-on's link, configuration included; never leaves the backend.
    pub manifest_url: String,
    pub enabled: bool,
}

type Row = (
    String,
    String,
    String,
    String,
    String,
    Option<String>,
    String,
    bool,
);

fn row((id, manifest_url, name, version, description, logo, host, enabled): Row) -> AddonRow {
    AddonRow {
        info: AddonInfo {
            id,
            name,
            version,
            description,
            logo,
            host,
        },
        manifest_url,
        enabled,
    }
}

pub async fn addons(pool: &SqlitePool) -> AppResult<Vec<AddonRow>> {
    let pool = crate::db::device::pool(pool);
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT id, manifest_url, name, version, description, logo, host, enabled FROM stremio_addon ORDER BY position, id",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(row).collect())
}

/// Adds the add-on last, or refreshes what its manifest says when it is already there.
pub async fn upsert(
    pool: &SqlitePool,
    info: &AddonInfo,
    manifest_url: &str,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query(
        "INSERT INTO stremio_addon (id, manifest_url, name, version, description, logo, host, enabled, position, added_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, (SELECT COALESCE(MAX(position), -1) + 1 FROM stremio_addon), ?) \
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, version = excluded.version, \
         description = excluded.description, logo = excluded.logo, host = excluded.host",
    )
    .bind(&info.id)
    .bind(manifest_url)
    .bind(&info.name)
    .bind(&info.version)
    .bind(&info.description)
    .bind(&info.logo)
    .bind(&info.host)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn remove(pool: &SqlitePool, id: &str) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query("DELETE FROM stremio_addon WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn set_enabled(pool: &SqlitePool, id: &str, enabled: bool) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query("UPDATE stremio_addon SET enabled = ? WHERE id = ?")
        .bind(enabled)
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

    fn info(id: &str, name: &str) -> AddonInfo {
        AddonInfo {
            id: id.into(),
            name: name.into(),
            version: "1".into(),
            description: String::new(),
            logo: None,
            host: "a.example".into(),
        }
    }

    #[tokio::test]
    async fn addons_keep_their_order_and_refresh_in_place() {
        let pool = pool().await;
        upsert(
            &pool,
            &info("stremio:a", "A"),
            "https://a.example/a/manifest.json",
            1,
        )
        .await
        .unwrap();
        upsert(
            &pool,
            &info("stremio:b", "B"),
            "https://a.example/b/manifest.json",
            2,
        )
        .await
        .unwrap();
        upsert(
            &pool,
            &info("stremio:a", "A2"),
            "https://a.example/a/manifest.json",
            3,
        )
        .await
        .unwrap();
        set_enabled(&pool, "stremio:b", false).await.unwrap();
        let all = addons(&pool).await.unwrap();
        let seen: Vec<(&str, &str, bool)> = all
            .iter()
            .map(|a| (a.info.id.as_str(), a.info.name.as_str(), a.enabled))
            .collect();
        assert_eq!(seen, [("stremio:a", "A2", true), ("stremio:b", "B", false)]);
        remove(&pool, "stremio:a").await.unwrap();
        assert_eq!(addons(&pool).await.unwrap().len(), 1);
    }
}

//! Movies & TV source lists (`ext_repo`) and installed extensions (`ext_installed`). They belong
//! to the install, so every function reads Default's database through `db::device::pool`.

use sqlx::SqlitePool;

use crate::errors::AppResult;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepoRow {
    pub url: String,
    pub name: String,
    pub key_id: String,
    pub pubkey: String,
    pub added_at: i64,
    pub last_checked: Option<i64>,
    pub last_error: Option<String>,
    pub last_error_kind: Option<String>,
}

type RepoTuple = (
    String,
    String,
    String,
    String,
    i64,
    Option<i64>,
    Option<String>,
    Option<String>,
);

fn repo_row(
    (url, name, key_id, pubkey, added_at, last_checked, last_error, last_error_kind): RepoTuple,
) -> RepoRow {
    RepoRow {
        url,
        name,
        key_id,
        pubkey,
        added_at,
        last_checked,
        last_error,
        last_error_kind,
    }
}

pub async fn repos(pool: &SqlitePool) -> AppResult<Vec<RepoRow>> {
    let pool = crate::db::device::pool(pool);
    let rows: Vec<RepoTuple> = sqlx::query_as(
        "SELECT url, name, key_id, pubkey, added_at, last_checked, last_error, last_error_kind FROM ext_repo ORDER BY added_at, url",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(repo_row).collect())
}

pub async fn repo(pool: &SqlitePool, url: &str) -> AppResult<Option<RepoRow>> {
    let pool = crate::db::device::pool(pool);
    let row: Option<RepoTuple> = sqlx::query_as(
        "SELECT url, name, key_id, pubkey, added_at, last_checked, last_error, last_error_kind FROM ext_repo WHERE url = ?",
    )
    .bind(url)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(repo_row))
}

/// Pins a new list's key; an existing list keeps the key it was added with.
pub async fn add_repo(
    pool: &SqlitePool,
    url: &str,
    name: &str,
    key_id: &str,
    pubkey: &str,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query(
        "INSERT INTO ext_repo (url, name, key_id, pubkey, added_at) VALUES (?, ?, ?, ?, ?) \
         ON CONFLICT(url) DO NOTHING",
    )
    .bind(url)
    .bind(name)
    .bind(key_id)
    .bind(pubkey)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

/// Records a check: its time, the list's current name, and why it failed, if it did.
pub async fn mark_checked(
    pool: &SqlitePool,
    url: &str,
    name: Option<&str>,
    error: Option<(&str, &str)>,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    sqlx::query(
        "UPDATE ext_repo SET last_checked = ?, name = COALESCE(?, name), last_error = ?, last_error_kind = ? WHERE url = ?",
    )
    .bind(now)
    .bind(name)
    .bind(error.map(|(_, message)| message))
    .bind(error.map(|(kind, _)| kind))
    .bind(url)
    .execute(pool)
    .await?;
    Ok(())
}

/// Removes the list and everything installed from it.
pub async fn remove_repo(pool: &SqlitePool, url: &str) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM ext_installed WHERE repo_url = ?")
        .bind(url)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM ext_repo WHERE url = ?")
        .bind(url)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledRow {
    pub id: String,
    pub repo_url: String,
    pub version: String,
    pub kind: String,
    pub manifest_json: String,
    pub sha256: String,
    pub overrides_json: String,
    pub enabled: bool,
    pub priority: i64,
    pub status: Option<String>,
}

type InstalledTuple = (
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    bool,
    i64,
    Option<String>,
);

fn installed_row(
    (id, repo_url, version, kind, manifest_json, sha256, overrides_json, enabled, priority, status): InstalledTuple,
) -> InstalledRow {
    InstalledRow {
        id,
        repo_url,
        version,
        kind,
        manifest_json,
        sha256,
        overrides_json,
        enabled,
        priority,
        status,
    }
}

/// Every installed extension, in the user's order.
pub async fn installed(pool: &SqlitePool) -> AppResult<Vec<InstalledRow>> {
    let pool = crate::db::device::pool(pool);
    let rows: Vec<InstalledTuple> = sqlx::query_as(
        "SELECT id, repo_url, version, kind, manifest_json, sha256, overrides_json, enabled, priority, status \
         FROM ext_installed ORDER BY priority, id",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(installed_row).collect())
}

/// What a list's latest index says about one extension.
pub struct Install<'a> {
    pub id: &'a str,
    pub version: &'a str,
    pub kind: &'a str,
    pub manifest_json: &'a str,
    pub sha256: &'a str,
    pub overrides_json: &'a str,
    pub status: Option<&'a str>,
}

/// Brings a list's extensions in line with its index in one transaction: new ones arrive off and
/// last in order, updated ones keep their on/off state and place, and ones the index dropped go.
/// An id another list already installed stays with that list. Returns the ids now from this list.
pub async fn apply_index(
    pool: &SqlitePool,
    repo_url: &str,
    entries: &[Install<'_>],
    now: i64,
) -> AppResult<Vec<String>> {
    let pool = crate::db::device::pool(pool);
    let mut tx = pool.begin().await?;
    let mut kept = Vec::new();
    for entry in entries {
        let owner: Option<String> =
            sqlx::query_scalar("SELECT repo_url FROM ext_installed WHERE id = ?")
                .bind(entry.id)
                .fetch_optional(&mut *tx)
                .await?;
        if owner.as_deref().is_some_and(|owner| owner != repo_url) {
            continue;
        }
        sqlx::query(
            "INSERT INTO ext_installed (id, repo_url, version, kind, manifest_json, sha256, overrides_json, enabled, priority, status, installed_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, (SELECT COALESCE(MAX(priority), -1) + 1 FROM ext_installed), ?, ?, ?) \
             ON CONFLICT(id) DO UPDATE SET version = excluded.version, kind = excluded.kind, manifest_json = excluded.manifest_json, \
             sha256 = excluded.sha256, overrides_json = excluded.overrides_json, status = excluded.status, updated_at = excluded.updated_at",
        )
        .bind(entry.id)
        .bind(repo_url)
        .bind(entry.version)
        .bind(entry.kind)
        .bind(entry.manifest_json)
        .bind(entry.sha256)
        .bind(entry.overrides_json)
        .bind(entry.status)
        .bind(now)
        .bind(now)
        .execute(&mut *tx)
        .await?;
        kept.push(entry.id.to_string());
    }
    let existing: Vec<String> =
        sqlx::query_scalar("SELECT id FROM ext_installed WHERE repo_url = ?")
            .bind(repo_url)
            .fetch_all(&mut *tx)
            .await?;
    for id in existing.iter().filter(|id| !kept.contains(id)) {
        sqlx::query("DELETE FROM ext_installed WHERE id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(kept)
}

pub async fn set_enabled(pool: &SqlitePool, ids: &[String], enabled: bool) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    let mut tx = pool.begin().await?;
    for id in ids {
        sqlx::query("UPDATE ext_installed SET enabled = ? WHERE id = ?")
            .bind(enabled)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Puts `ids` first, in that order; the others follow in their old order.
pub async fn set_order(pool: &SqlitePool, ids: &[String]) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    let mut tx = pool.begin().await?;
    let mut all: Vec<String> =
        sqlx::query_scalar("SELECT id FROM ext_installed ORDER BY priority, id")
            .fetch_all(&mut *tx)
            .await?;
    all.retain(|id| !ids.contains(id));
    let ordered = ids.iter().filter(|id| !id.is_empty()).cloned().chain(all);
    for (priority, id) in ordered.enumerate() {
        sqlx::query("UPDATE ext_installed SET priority = ? WHERE id = ?")
            .bind(i64::try_from(priority).unwrap_or(i64::MAX))
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// How an extension did on one call: found something, failed, or (neither) found nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Found,
    Failed,
}

/// Counts one call; `avg_ms` moves a fifth of the way towards this call's time.
pub async fn record_outcome(
    pool: &SqlitePool,
    id: &str,
    outcome: Outcome,
    ms: i64,
    now: i64,
) -> AppResult<()> {
    let pool = crate::db::device::pool(pool);
    let (found, failed) = match outcome {
        Outcome::Found => (1, 0),
        Outcome::Failed => (0, 1),
    };
    sqlx::query(
        "INSERT INTO ext_stats (id, successes, failures, avg_ms, updated_at) VALUES (?, ?, ?, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET successes = successes + excluded.successes, failures = failures + excluded.failures, \
         avg_ms = (avg_ms * 4 + excluded.avg_ms) / 5, updated_at = excluded.updated_at",
    )
    .bind(id)
    .bind(found)
    .bind(failed)
    .bind(ms.max(0))
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

/// How a source has done on this device: calls that found streams, calls that failed, and how
/// long its calls take on average.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SourceStats {
    pub successes: i64,
    pub failures: i64,
    pub avg_ms: i64,
}

/// Stats per extension id.
pub async fn stats(pool: &SqlitePool) -> AppResult<std::collections::HashMap<String, SourceStats>> {
    let pool = crate::db::device::pool(pool);
    let rows: Vec<(String, i64, i64, i64)> =
        sqlx::query_as("SELECT id, successes, failures, avg_ms FROM ext_stats")
            .fetch_all(pool)
            .await?;
    Ok(rows
        .into_iter()
        .map(|(id, successes, failures, avg_ms)| {
            (
                id,
                SourceStats {
                    successes,
                    failures,
                    avg_ms,
                },
            )
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn entry<'a>(id: &'a str, version: &'a str) -> Install<'a> {
        Install {
            id,
            version,
            kind: "provider",
            manifest_json: "{}",
            sha256: "00",
            overrides_json: "{}",
            status: None,
        }
    }

    #[tokio::test]
    async fn an_index_installs_off_keeps_choices_and_drops_what_it_lost() {
        let pool = pool().await;
        add_repo(&pool, "https://a/index.json", "A", "k", "p", 1)
            .await
            .unwrap();
        add_repo(&pool, "https://b/index.json", "B", "k", "p", 2)
            .await
            .unwrap();
        // Re-adding keeps the first pinned key.
        add_repo(&pool, "https://a/index.json", "A2", "other", "q", 3)
            .await
            .unwrap();
        assert_eq!(
            repo(&pool, "https://a/index.json")
                .await
                .unwrap()
                .unwrap()
                .key_id,
            "k"
        );

        apply_index(
            &pool,
            "https://a/index.json",
            &[entry("x", "1"), entry("y", "1")],
            5,
        )
        .await
        .unwrap();
        set_enabled(&pool, &["y".into()], true).await.unwrap();
        set_order(&pool, &["y".into()]).await.unwrap();
        // b can't take over a's extension.
        let kept = apply_index(
            &pool,
            "https://b/index.json",
            &[entry("y", "9"), entry("z", "1")],
            6,
        )
        .await
        .unwrap();
        assert_eq!(kept, ["z"]);
        apply_index(&pool, "https://a/index.json", &[entry("y", "2")], 7)
            .await
            .unwrap();
        let rows = installed(&pool).await.unwrap();
        let summary: Vec<_> = rows
            .iter()
            .map(|r| (r.id.as_str(), r.version.as_str(), r.enabled))
            .collect();
        assert_eq!(summary, [("y", "2", true), ("z", "1", false)]);

        remove_repo(&pool, "https://a/index.json").await.unwrap();
        assert_eq!(installed(&pool).await.unwrap().len(), 1);
        mark_checked(
            &pool,
            "https://b/index.json",
            None,
            Some(("network", "down")),
            9,
        )
        .await
        .unwrap();
        let b = repo(&pool, "https://b/index.json").await.unwrap().unwrap();
        assert_eq!(
            (b.name.as_str(), b.last_error_kind.as_deref()),
            ("B", Some("network"))
        );
    }

    #[tokio::test]
    async fn outcomes_are_counted_per_extension() {
        let pool = pool().await;
        record_outcome(&pool, "a", Outcome::Found, 100, 1)
            .await
            .unwrap();
        record_outcome(&pool, "a", Outcome::Failed, 600, 2)
            .await
            .unwrap();
        record_outcome(&pool, "a", Outcome::Found, 100, 3)
            .await
            .unwrap();
        let a = stats(&pool).await.unwrap()["a"];
        assert_eq!((a.successes, a.failures), (2, 1));
    }
}

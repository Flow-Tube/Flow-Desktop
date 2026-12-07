//! The viewer's own Movies & TV lists (3.1), in the active profile's database. Each item keeps a
//! copy of its title, year and poster so a list shows without TMDB. In master backups through
//! `titles::backup`, never synced.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};

use crate::errors::{AppError, AppResult};
use crate::titles::dynamic_lists::ListRules;
use crate::titles::id::TitleId;
use crate::titles::model::TitleKind;

/// A list as Library shows it: its name, how many titles it holds and the first few posters.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleList {
    pub id: i64,
    pub name: String,
    pub count: u32,
    pub covers: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
    /// A dynamic list's rules; its titles are worked out when it opens, so it holds none.
    pub rules: Option<ListRules>,
}

fn read_rules(json: Option<&str>) -> Option<ListRules> {
    json.and_then(|j| serde_json::from_str(j).ok())
}

/// A movie or show in a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListItem {
    pub id: String,
    pub kind: TitleKind,
    pub tmdb: u64,
    pub title: String,
    pub year: Option<u16>,
    pub poster: Option<String>,
    #[serde(default)]
    pub added_at: i64,
}

impl ListItem {
    /// The item's id, when it names the same movie or show its kind and TMDB number do.
    pub fn checked_id(&self) -> Option<TitleId> {
        let id = TitleId::parse(&self.id)?;
        let expected = match self.kind {
            TitleKind::Movie => TitleId::Movie(self.tmdb),
            TitleKind::Tv => TitleId::Show(self.tmdb),
        };
        (id == expected).then_some(id)
    }
}

/// Posters a list shows in Library.
const COVERS: i64 = 4;

#[derive(sqlx::FromRow)]
struct ListRow {
    id: i64,
    name: String,
    count: i64,
    created_at: i64,
    updated_at: i64,
    rules: Option<String>,
}

#[derive(sqlx::FromRow)]
struct ItemRow {
    title_id: String,
    kind: String,
    tmdb_id: i64,
    title: String,
    year: Option<i64>,
    poster: Option<String>,
    added_at: i64,
}

fn list_item(row: ItemRow) -> Option<ListItem> {
    Some(ListItem {
        kind: match row.kind.as_str() {
            "movie" => TitleKind::Movie,
            "tv" => TitleKind::Tv,
            _ => return None,
        },
        id: row.title_id,
        tmdb: u64::try_from(row.tmdb_id).ok()?,
        title: row.title,
        year: row.year.and_then(|y| u16::try_from(y).ok()),
        poster: row.poster,
        added_at: row.added_at,
    })
}

/// Every list in the viewer's order.
pub async fn lists(pool: &SqlitePool) -> AppResult<Vec<TitleList>> {
    let rows: Vec<ListRow> = sqlx::query_as(
        "SELECT l.id, l.name, l.created_at, l.updated_at, l.rules, \
         (SELECT COUNT(*) FROM title_list_items i WHERE i.list_id = l.id) AS count \
         FROM title_lists l ORDER BY l.position, l.id",
    )
    .fetch_all(pool)
    .await?;
    let covers: Vec<(i64, String)> = sqlx::query_as(
        "SELECT list_id, poster FROM (SELECT list_id, poster, ROW_NUMBER() OVER \
         (PARTITION BY list_id ORDER BY position, added_at) AS n FROM title_list_items \
         WHERE poster IS NOT NULL) WHERE n <= ? ORDER BY list_id, n",
    )
    .bind(COVERS)
    .fetch_all(pool)
    .await?;
    let mut by_list: HashMap<i64, Vec<String>> = HashMap::new();
    for (list, poster) in covers {
        by_list.entry(list).or_default().push(poster);
    }
    Ok(rows
        .into_iter()
        .map(|row| TitleList {
            covers: by_list.remove(&row.id).unwrap_or_default(),
            id: row.id,
            name: row.name,
            count: u32::try_from(row.count).unwrap_or(0),
            created_at: row.created_at,
            updated_at: row.updated_at,
            rules: read_rules(row.rules.as_deref()),
        })
        .collect())
}

pub async fn list_count(pool: &SqlitePool) -> AppResult<u32> {
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM title_lists")
        .fetch_one(pool)
        .await?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

async fn exists(db: &mut SqliteConnection, list: i64) -> AppResult<()> {
    let found: Option<i64> = sqlx::query_scalar("SELECT id FROM title_lists WHERE id = ?")
        .bind(list)
        .fetch_optional(&mut *db)
        .await?;
    found
        .map(|_| ())
        .ok_or_else(|| AppError::Validation("This list is gone".into()))
}

/// A list's titles in the viewer's order.
pub async fn items(pool: &SqlitePool, list: i64) -> AppResult<Vec<ListItem>> {
    exists(&mut *pool.acquire().await?, list).await?;
    let rows: Vec<ItemRow> = sqlx::query_as(
        "SELECT title_id, kind, tmdb_id, title, year, poster, added_at FROM title_list_items \
         WHERE list_id = ? ORDER BY position, added_at",
    )
    .bind(list)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().filter_map(list_item).collect())
}

/// A new, empty list after the others.
pub async fn create(db: &mut SqliteConnection, name: &str, now: i64) -> AppResult<TitleList> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO title_lists (name, position, created_at, updated_at) \
         VALUES (?, (SELECT COALESCE(MAX(position) + 1, 0) FROM title_lists), ?, ?) RETURNING id",
    )
    .bind(name)
    .bind(now)
    .bind(now)
    .fetch_one(&mut *db)
    .await?;
    Ok(TitleList {
        id,
        name: name.to_owned(),
        count: 0,
        covers: Vec::new(),
        created_at: now,
        updated_at: now,
        rules: None,
    })
}

/// Whether the list works its titles out from rules, so titles can't be added to it.
pub async fn is_dynamic(db: &mut SqliteConnection, list: i64) -> AppResult<bool> {
    let rules: Option<Option<String>> =
        sqlx::query_scalar("SELECT rules FROM title_lists WHERE id = ?")
            .bind(list)
            .fetch_optional(&mut *db)
            .await?;
    Ok(matches!(rules, Some(Some(_))))
}

/// Makes a list dynamic with `rules`, or ordinary again with `None`.
pub async fn set_rules(
    db: &mut SqliteConnection,
    list: i64,
    rules: Option<&ListRules>,
    now: i64,
) -> AppResult<()> {
    let json = rules.map(serde_json::to_string).transpose()?;
    let done = sqlx::query("UPDATE title_lists SET rules = ?, updated_at = ? WHERE id = ?")
        .bind(json)
        .bind(now)
        .bind(list)
        .execute(&mut *db)
        .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::Validation("This list is gone".into()));
    }
    Ok(())
}

pub async fn rename(pool: &SqlitePool, list: i64, name: &str, now: i64) -> AppResult<()> {
    let done = sqlx::query("UPDATE title_lists SET name = ?, updated_at = ? WHERE id = ?")
        .bind(name)
        .bind(now)
        .bind(list)
        .execute(pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(AppError::Validation("This list is gone".into()));
    }
    Ok(())
}

pub async fn delete(pool: &SqlitePool, list: i64) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM title_list_items WHERE list_id = ?")
        .bind(list)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM title_lists WHERE id = ?")
        .bind(list)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

/// Puts the lists in this order; lists left out keep their place after these.
pub async fn order_lists(pool: &SqlitePool, ids: &[i64]) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for (position, id) in ids.iter().enumerate() {
        sqlx::query("UPDATE title_lists SET position = ? WHERE id = ?")
            .bind(i64::try_from(position).unwrap_or(i64::MAX))
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn item_count(db: &mut SqliteConnection, list: i64) -> AppResult<u32> {
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM title_list_items WHERE list_id = ?")
        .bind(list)
        .fetch_one(&mut *db)
        .await?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

/// Adds titles at the end of a list, each once; returns how many were new. Items are checked by
/// the caller.
pub async fn add(
    db: &mut SqliteConnection,
    list: i64,
    items: &[ListItem],
    now: i64,
) -> AppResult<u64> {
    exists(&mut *db, list).await?;
    let mut added = 0;
    for item in items {
        let done = sqlx::query(
            "INSERT OR IGNORE INTO title_list_items \
             (list_id, title_id, kind, tmdb_id, title, year, poster, position, added_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, \
             (SELECT COALESCE(MAX(position) + 1, 0) FROM title_list_items WHERE list_id = ?), ?)",
        )
        .bind(list)
        .bind(&item.id)
        .bind(item.kind.as_str())
        .bind(i64::try_from(item.tmdb).unwrap_or(i64::MAX))
        .bind(&item.title)
        .bind(item.year)
        .bind(&item.poster)
        .bind(list)
        .bind(if item.added_at > 0 {
            item.added_at
        } else {
            now
        })
        .execute(&mut *db)
        .await?;
        added += done.rows_affected();
    }
    touch(db, list, now).await?;
    Ok(added)
}

async fn touch(db: &mut SqliteConnection, list: i64, now: i64) -> AppResult<()> {
    sqlx::query("UPDATE title_lists SET updated_at = ? WHERE id = ?")
        .bind(now)
        .bind(list)
        .execute(&mut *db)
        .await?;
    Ok(())
}

pub async fn remove(pool: &SqlitePool, list: i64, ids: &[String], now: i64) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for id in ids {
        sqlx::query("DELETE FROM title_list_items WHERE list_id = ? AND title_id = ?")
            .bind(list)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    touch(&mut tx, list, now).await?;
    tx.commit().await?;
    Ok(())
}

/// Puts a list's titles in this order; titles left out keep their place after these.
pub async fn order_items(pool: &SqlitePool, list: i64, ids: &[String]) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    exists(&mut tx, list).await?;
    for (position, id) in ids.iter().enumerate() {
        sqlx::query("UPDATE title_list_items SET position = ? WHERE list_id = ? AND title_id = ?")
            .bind(i64::try_from(position).unwrap_or(i64::MAX))
            .bind(list)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// The lists a title is in.
pub async fn memberships(pool: &SqlitePool, id: TitleId) -> AppResult<Vec<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT list_id FROM title_list_items WHERE title_id = ? ORDER BY list_id",
    )
    .bind(id.to_string())
    .fetch_all(pool)
    .await?)
}

/// A list with its titles, as master backups keep it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListBackup {
    pub name: String,
    pub created_at: i64,
    pub items: Vec<ListItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rules: Option<ListRules>,
}

pub async fn export(pool: &SqlitePool) -> AppResult<Vec<ListBackup>> {
    let mut out = Vec::new();
    for list in lists(pool).await? {
        out.push(ListBackup {
            items: items(pool, list.id).await?,
            name: list.name,
            created_at: list.created_at,
            rules: list.rules,
        });
    }
    Ok(out)
}

/// The list with this name, made when there is none; for merging a backup.
pub async fn find_or_create(
    db: &mut SqliteConnection,
    name: &str,
    created_at: i64,
) -> AppResult<i64> {
    let found: Option<i64> =
        sqlx::query_scalar("SELECT id FROM title_lists WHERE name = ? ORDER BY id LIMIT 1")
            .bind(name)
            .fetch_optional(&mut *db)
            .await?;
    match found {
        Some(id) => Ok(id),
        None => Ok(create(db, name, created_at).await?.id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn item(kind: TitleKind, tmdb: u64, title: &str) -> ListItem {
        let id = match kind {
            TitleKind::Movie => TitleId::Movie(tmdb),
            TitleKind::Tv => TitleId::Show(tmdb),
        };
        ListItem {
            id: id.to_string(),
            kind,
            tmdb,
            title: title.into(),
            year: Some(2020),
            poster: Some(format!("/{tmdb}.jpg")),
            added_at: 0,
        }
    }

    #[tokio::test]
    async fn lists_keep_their_titles_in_the_viewers_order() {
        let pool = pool().await;
        let mut db = pool.acquire().await.unwrap();
        let weekend = create(&mut db, "Weekend", 1).await.unwrap();
        let family = create(&mut db, "With family", 2).await.unwrap();
        let items_in = [
            item(TitleKind::Movie, 603, "The Matrix"),
            item(TitleKind::Tv, 1399, "Game of Thrones"),
            item(TitleKind::Movie, 27205, "Inception"),
        ];
        assert_eq!(add(&mut db, weekend.id, &items_in, 10).await.unwrap(), 3);
        // A title already there is kept once.
        assert_eq!(
            add(&mut db, weekend.id, &items_in[..1], 11).await.unwrap(),
            0
        );
        add(&mut db, family.id, &items_in[..1], 12).await.unwrap();
        drop(db);

        order_items(
            &pool,
            weekend.id,
            &[
                "title:m27205".into(),
                "title:m603".into(),
                "title:t1399".into(),
            ],
        )
        .await
        .unwrap();
        let titles: Vec<String> = items(&pool, weekend.id)
            .await
            .unwrap()
            .into_iter()
            .map(|i| i.title)
            .collect();
        assert_eq!(titles, ["Inception", "The Matrix", "Game of Thrones"]);

        let all = lists(&pool).await.unwrap();
        assert_eq!(
            all.iter()
                .map(|l| (l.name.as_str(), l.count))
                .collect::<Vec<_>>(),
            [("Weekend", 3), ("With family", 1)]
        );
        assert_eq!(all[0].covers, ["/27205.jpg", "/603.jpg", "/1399.jpg"]);
        assert_eq!(
            memberships(&pool, TitleId::Movie(603)).await.unwrap(),
            [weekend.id, family.id]
        );

        order_lists(&pool, &[family.id, weekend.id]).await.unwrap();
        remove(&pool, family.id, &["title:m603".into()], 20)
            .await
            .unwrap();
        delete(&pool, weekend.id).await.unwrap();
        let left = lists(&pool).await.unwrap();
        assert_eq!(
            left.iter()
                .map(|l| (l.name.as_str(), l.count))
                .collect::<Vec<_>>(),
            [("With family", 0)]
        );
        assert!(items(&pool, weekend.id).await.is_err());
        assert!(
            memberships(&pool, TitleId::Movie(603))
                .await
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn an_item_must_name_the_title_it_claims() {
        assert!(item(TitleKind::Movie, 603, "A").checked_id().is_some());
        let mut wrong = item(TitleKind::Movie, 603, "A");
        wrong.kind = TitleKind::Tv;
        assert!(wrong.checked_id().is_none());
        wrong.id = "title:e1:1:1".into();
        assert!(wrong.checked_id().is_none());
    }

    #[tokio::test]
    async fn a_dynamic_lists_rules_are_kept_and_backed_up() {
        let pool = pool().await;
        let mut db = pool.acquire().await.unwrap();
        let plain = create(&mut db, "Weekend", 1).await.unwrap();
        let smart = create(&mut db, "90s sci-fi", 2).await.unwrap();
        let rules = ListRules {
            hide_finished: true,
            ..ListRules::default()
        };
        set_rules(&mut db, smart.id, Some(&rules), 3).await.unwrap();
        assert!(!is_dynamic(&mut db, plain.id).await.unwrap());
        assert!(is_dynamic(&mut db, smart.id).await.unwrap());
        drop(db);
        let all = lists(&pool).await.unwrap();
        assert_eq!(all[0].rules, None);
        assert_eq!(all[1].rules.as_ref(), Some(&rules));
        let backup = export(&pool).await.unwrap();
        assert_eq!(backup[1].rules.as_ref(), Some(&rules));
        let json = serde_json::to_string(&backup[0]).unwrap();
        assert!(!json.contains("rules"), "ordinary lists back up as before");
    }
}

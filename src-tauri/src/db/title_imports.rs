//! Movies & TV imports and their undo journal (migration 0059). Every write an import makes is
//! journalled with the row it replaced, and Undo puts those rows back, newest first.

use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};

use crate::db::title_diary::{NewDiary, diary_add};
use crate::db::titles::{LibraryEntry, library_put, library_remove, progress_key};
use crate::errors::{AppError, AppResult};
use crate::titles::id::TitleId;

/// One import, for the list on the import page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRecord {
    pub id: i64,
    pub source: String,
    pub file_name: String,
    pub titles: u32,
    pub episodes: u32,
    pub diary: u32,
    pub lists: u32,
    pub created_at: i64,
    pub undone_at: Option<i64>,
}

/// What an import wrote, counted.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Counts {
    pub titles: u32,
    pub episodes: u32,
    pub diary: u32,
    pub lists: u32,
}

/// A movie's or episode's row before the import marked it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct ProgressBefore {
    watched: bool,
    rating: Option<u8>,
}

/// An import being written, inside the caller's transaction.
pub struct Journal {
    pub id: i64,
    pub counts: Counts,
}

const DAY_MS: i64 = 12 * 3_600_000;

impl Journal {
    pub async fn start(
        db: &mut SqliteConnection,
        source: &str,
        file_name: &str,
        now: i64,
    ) -> AppResult<Self> {
        let id = sqlx::query(
            "INSERT INTO title_imports (source, file_name, created_at) VALUES (?, ?, ?)",
        )
        .bind(source)
        .bind(file_name)
        .bind(now)
        .execute(&mut *db)
        .await?
        .last_insert_rowid();
        Ok(Self {
            id,
            counts: Counts::default(),
        })
    }

    async fn note(
        &self,
        db: &mut SqliteConnection,
        what: &str,
        reference: &str,
        before: Option<String>,
    ) -> AppResult<()> {
        sqlx::query(
            "INSERT INTO title_import_changes (import_id, what, ref, before) VALUES (?, ?, ?, ?)",
        )
        .bind(self.id)
        .bind(what)
        .bind(reference)
        .bind(before)
        .execute(&mut *db)
        .await?;
        Ok(())
    }

    /// Writes `entry`, journalling the row it replaces. `before` is the row as read.
    pub async fn library(
        &mut self,
        db: &mut SqliteConnection,
        before: Option<&LibraryEntry>,
        entry: &LibraryEntry,
        now: i64,
    ) -> AppResult<()> {
        if before == Some(entry) {
            return Ok(());
        }
        let saved = before.map(serde_json::to_string).transpose()?;
        self.note(db, "library", &entry.id, saved).await?;
        library_put(&mut *db, entry, now).await?;
        self.counts.titles += 1;
        Ok(())
    }

    /// Marks a movie or episode watched and fills its rating, keeping one the viewer gave.
    pub async fn watched(
        &mut self,
        db: &mut SqliteConnection,
        id: TitleId,
        rating: Option<u8>,
        now: i64,
    ) -> AppResult<()> {
        let (kind, tmdb, season, episode) = progress_key(id)?;
        let media_id = id.to_string();
        let current: Option<(bool, Option<i64>)> =
            sqlx::query_as("SELECT watched, rating FROM title_progress WHERE media_id = ?")
                .bind(&media_id)
                .fetch_optional(&mut *db)
                .await?;
        let rating = rating.filter(|r| (1..=10).contains(r)).map(i64::from);
        match current {
            None => {
                sqlx::query(
                    "INSERT INTO title_progress (media_id, kind, tmdb_id, season, episode, watched, rating, updated_at) \
                     VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
                )
                .bind(&media_id)
                .bind(kind)
                .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
                .bind(season.map(i64::from))
                .bind(episode.map(i64::from))
                .bind(rating)
                .bind(now)
                .execute(&mut *db)
                .await?;
                self.note(db, "progress", &media_id, None).await?;
            }
            Some((watched, kept)) if !watched || (kept.is_none() && rating.is_some()) => {
                let before = ProgressBefore {
                    watched,
                    rating: kept.and_then(|r| u8::try_from(r).ok()),
                };
                sqlx::query(
                    "UPDATE title_progress SET watched = 1, rating = COALESCE(rating, ?), updated_at = ? WHERE media_id = ?",
                )
                .bind(rating)
                .bind(now)
                .bind(&media_id)
                .execute(&mut *db)
                .await?;
                self.note(
                    db,
                    "progress",
                    &media_id,
                    Some(serde_json::to_string(&before)?),
                )
                .await?;
            }
            Some(_) => return Ok(()),
        }
        if matches!(id, TitleId::Episode { .. }) {
            self.counts.episodes += 1;
        }
        Ok(())
    }

    /// Adds a dated diary line unless the title already has one within half a day of it.
    pub async fn diary(
        &mut self,
        db: &mut SqliteConnection,
        line: &NewDiary,
        now: i64,
    ) -> AppResult<()> {
        let Some(at) = line.watched_at else {
            return Ok(());
        };
        let known: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM title_diary WHERE media_id = ? AND watched_at BETWEEN ? AND ? LIMIT 1",
        )
        .bind(line.media.to_string())
        .bind(at - DAY_MS)
        .bind(at + DAY_MS)
        .fetch_optional(&mut *db)
        .await?;
        if known.is_some() {
            return Ok(());
        }
        let id = diary_add(&mut *db, line, now).await?;
        self.note(db, "diary", &id.to_string(), None).await?;
        self.counts.diary += 1;
        Ok(())
    }

    /// The viewer's list with this name, made (and journalled) when there is none.
    pub async fn list(
        &mut self,
        db: &mut SqliteConnection,
        name: &str,
        now: i64,
    ) -> AppResult<i64> {
        let found: Option<i64> =
            sqlx::query_scalar("SELECT id FROM title_lists WHERE name = ? ORDER BY id LIMIT 1")
                .bind(name)
                .fetch_optional(&mut *db)
                .await?;
        if let Some(id) = found {
            return Ok(id);
        }
        let list = crate::db::title_lists::create(&mut *db, name, now).await?;
        self.note(db, "list", &list.id.to_string(), None).await?;
        self.counts.lists += 1;
        Ok(list.id)
    }

    pub async fn list_item(
        &mut self,
        db: &mut SqliteConnection,
        list: i64,
        item: &crate::db::title_lists::ListItem,
        now: i64,
    ) -> AppResult<()> {
        let added =
            crate::db::title_lists::add(&mut *db, list, std::slice::from_ref(item), now).await?;
        if added > 0 {
            self.note(db, "list_item", &format!("{list}\t{}", item.id), None)
                .await?;
        }
        Ok(())
    }

    /// Saves the counts; an import that changed nothing is not kept, as there is nothing to undo.
    pub async fn finish(&self, db: &mut SqliteConnection) -> AppResult<()> {
        if self.counts == Counts::default() {
            sqlx::query("DELETE FROM title_imports WHERE id = ?")
                .bind(self.id)
                .execute(&mut *db)
                .await?;
            return Ok(());
        }
        sqlx::query(
            "UPDATE title_imports SET titles = ?, episodes = ?, diary = ?, lists = ? WHERE id = ?",
        )
        .bind(i64::from(self.counts.titles))
        .bind(i64::from(self.counts.episodes))
        .bind(i64::from(self.counts.diary))
        .bind(i64::from(self.counts.lists))
        .bind(self.id)
        .execute(&mut *db)
        .await?;
        Ok(())
    }
}

type ImportRow = (i64, String, String, i64, i64, i64, i64, i64, Option<i64>);

pub async fn imports(pool: &SqlitePool) -> AppResult<Vec<ImportRecord>> {
    let rows: Vec<ImportRow> = sqlx::query_as(
        "SELECT id, source, file_name, titles, episodes, diary, lists, created_at, undone_at \
         FROM title_imports ORDER BY created_at DESC, id DESC",
    )
    .fetch_all(pool)
    .await?;
    let count = |n: i64| u32::try_from(n).unwrap_or(0);
    Ok(rows
        .into_iter()
        .map(
            |(id, source, file_name, titles, episodes, diary, lists, created_at, undone_at)| {
                ImportRecord {
                    id,
                    source,
                    file_name,
                    titles: count(titles),
                    episodes: count(episodes),
                    diary: count(diary),
                    lists: count(lists),
                    created_at,
                    undone_at,
                }
            },
        )
        .collect())
}

/// Puts back one journalled change.
async fn revert(
    tx: &mut SqliteConnection,
    what: &str,
    reference: &str,
    before: Option<String>,
    now: i64,
) -> AppResult<()> {
    match what {
        "library" => {
            let Some(id) = TitleId::parse(reference) else {
                return Ok(());
            };
            match before {
                Some(json) => {
                    let entry: LibraryEntry = serde_json::from_str(&json)?;
                    library_put(&mut *tx, &entry, now).await?;
                }
                None => library_remove(&mut *tx, id).await?,
            }
        }
        "progress" => {
            if let Some(json) = before {
                let before: ProgressBefore = serde_json::from_str(&json)?;
                sqlx::query("UPDATE title_progress SET watched = ?, rating = ? WHERE media_id = ?")
                    .bind(before.watched)
                    .bind(before.rating.map(i64::from))
                    .bind(reference)
                    .execute(&mut *tx)
                    .await?;
            } else {
                sqlx::query("DELETE FROM title_progress WHERE media_id = ? AND position_ms = 0")
                    .bind(reference)
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("UPDATE title_progress SET watched = 0 WHERE media_id = ?")
                    .bind(reference)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        "diary" => {
            if let Ok(id) = reference.parse::<i64>() {
                sqlx::query("DELETE FROM title_diary WHERE id = ?")
                    .bind(id)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        "list_item" => {
            if let Some((list, title)) = reference.split_once('\t')
                && let Ok(list) = list.parse::<i64>()
            {
                sqlx::query("DELETE FROM title_list_items WHERE list_id = ? AND title_id = ?")
                    .bind(list)
                    .bind(title)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        "list" => {
            // A list the viewer has put titles on since stays.
            if let Ok(list) = reference.parse::<i64>() {
                sqlx::query(
                    "DELETE FROM title_lists WHERE id = ? \
                     AND NOT EXISTS (SELECT 1 FROM title_list_items WHERE list_id = ?)",
                )
                .bind(list)
                .bind(list)
                .execute(&mut *tx)
                .await?;
            }
        }
        _ => {}
    }
    Ok(())
}

/// Puts back everything an import changed, newest change first. Changes the viewer made since
/// to the same rows are lost with it, as with any undo.
pub async fn undo(pool: &SqlitePool, import: i64, now: i64) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    let undone: Option<Option<i64>> =
        sqlx::query_scalar("SELECT undone_at FROM title_imports WHERE id = ?")
            .bind(import)
            .fetch_optional(&mut *tx)
            .await?;
    match undone {
        None => return Err(AppError::Validation("That import is gone".into())),
        Some(Some(_)) => return Ok(()),
        Some(None) => {}
    }
    let changes: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT what, ref, before FROM title_import_changes WHERE import_id = ? ORDER BY id DESC",
    )
    .bind(import)
    .fetch_all(&mut *tx)
    .await?;
    for (what, reference, before) in changes {
        revert(&mut tx, &what, &reference, before, now).await?;
    }
    sqlx::query("UPDATE title_imports SET undone_at = ? WHERE id = ?")
        .bind(now)
        .bind(import)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM title_import_changes WHERE import_id = ?")
        .bind(import)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::title_diary::DiarySource;
    use crate::db::titles::library_get;
    use crate::titles::model::TitleKind;
    use crate::titles::tracker::TrackStatus;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn line(media: TitleId, at: i64) -> NewDiary {
        NewDiary {
            media,
            title: "Heat".into(),
            poster: None,
            episodes: None,
            watched_at: Some(at),
            rewatch: false,
            rating: Some(9),
            note: None,
            source: DiarySource::Manual,
        }
    }

    #[tokio::test]
    async fn undo_puts_every_row_back() {
        let pool = pool().await;
        let heat = TitleId::Movie(949);
        let mut own = LibraryEntry::untracked(TitleKind::Movie, 949, "Heat".into(), None, None);
        own.status = TrackStatus::Dropped;
        library_put(&pool, &own, 1).await.unwrap();
        let mut db = pool.acquire().await.unwrap();
        diary_add(&mut *db, &line(heat, 1_000_000_000), 1)
            .await
            .unwrap();

        let mut tx = pool.begin().await.unwrap();
        let mut journal = Journal::start(&mut tx, "letterboxd", "x.zip", 2)
            .await
            .unwrap();
        let mut filled = own.clone();
        filled.rating = Some(9);
        journal
            .library(&mut tx, Some(&own), &filled, 2)
            .await
            .unwrap();
        journal.watched(&mut tx, heat, None, 2).await.unwrap();
        journal
            .diary(&mut tx, &line(heat, 1_000_000_000 + 3_600_000), 2)
            .await
            .unwrap();
        journal
            .diary(&mut tx, &line(heat, 2_000_000_000), 2)
            .await
            .unwrap();
        let list = journal.list(&mut tx, "Sunday films", 2).await.unwrap();
        let item = crate::db::title_lists::ListItem {
            id: heat.to_string(),
            kind: TitleKind::Movie,
            tmdb: 949,
            title: "Heat".into(),
            year: None,
            poster: None,
            added_at: 0,
        };
        journal.list_item(&mut tx, list, &item, 2).await.unwrap();
        journal.finish(&mut tx).await.unwrap();
        tx.commit().await.unwrap();

        assert_eq!(
            journal.counts,
            Counts {
                titles: 1,
                episodes: 0,
                diary: 1,
                lists: 1
            },
            "the diary line an hour from an existing one is not added twice"
        );
        let record = &imports(&pool).await.unwrap()[0];
        assert_eq!(record.diary, 1);

        undo(&pool, record.id, 3).await.unwrap();
        let back = library_get(&pool, heat).await.unwrap().unwrap();
        assert_eq!(back.rating, None);
        assert_eq!(back.status, TrackStatus::Dropped);
        let progress: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM title_progress")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(progress, 0);
        let diary: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM title_diary")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(diary, 1, "the viewer's own line stays");
        let lists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM title_lists")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(lists, 0);
        assert!(imports(&pool).await.unwrap()[0].undone_at.is_some());
    }
}

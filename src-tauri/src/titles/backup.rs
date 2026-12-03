//! The Movies & TV tracker in master backups (Q12): tracked titles, what was watched and the
//! diary. A restore merges: the newer side of each title or movie or episode wins, and diary
//! lines already here are kept once. Never part of sync; Flow for Android skips the entry.

use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};

use super::id::TitleId;
use super::tracker::{MAX_NOTE_CHARS, owner_of};
use crate::db::title_diary::{self as diary, DiaryEntry};
use crate::db::title_lists::{self as lists, ListBackup};
use crate::db::title_local_matches::{self as local_matches, LocalMatch};
use crate::db::titles::{self as store, LibraryEntry};
use crate::errors::AppResult;

pub const BACKUP_VERSION: u32 = 1;
/// Records past these are left out of a restore rather than filling the database.
const MAX_RECORDS: usize = 200_000;
const MAX_TEXT_CHARS: usize = 2_048;
const MAX_LISTS: usize = 200;
const MAX_LIST_NAME_CHARS: usize = 100;

/// One movie's or episode's progress, as `title_progress` keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProgressRecord {
    pub media_id: String,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub watched: bool,
    pub updated_at: i64,
    pub rating: Option<i64>,
    pub dismissed_at: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrackerBackup {
    pub version: u32,
    pub library: Vec<LibraryEntry>,
    pub progress: Vec<ProgressRecord>,
    pub diary: Vec<DiaryEntry>,
    pub lists: Vec<ListBackup>,
    /// Local files matched to titles (Phase 5). A file id is its path's hash, so these only apply
    /// on the computer they came from.
    pub matches: Vec<LocalMatch>,
}

impl TrackerBackup {
    pub fn is_empty(&self) -> bool {
        self.library.is_empty()
            && self.progress.is_empty()
            && self.diary.is_empty()
            && self.lists.is_empty()
            && self.matches.is_empty()
    }
}

pub async fn export(pool: &SqlitePool) -> AppResult<TrackerBackup> {
    let progress: Vec<ProgressRecord> = sqlx::query_as(
        "SELECT media_id, position_ms, duration_ms, watched, updated_at, rating, dismissed_at \
         FROM title_progress ORDER BY media_id",
    )
    .fetch_all(pool)
    .await?;
    Ok(TrackerBackup {
        version: BACKUP_VERSION,
        library: store::library(pool).await?,
        progress,
        diary: diary::diary_all(pool).await?,
        lists: lists::export(pool).await?,
        matches: local_matches::all(pool).await?,
    })
}

fn short(text: &str) -> bool {
    text.chars().count() <= MAX_TEXT_CHARS
}

fn valid_rating(rating: Option<i64>) -> bool {
    rating.is_none_or(|r| (1..=10).contains(&r))
}

fn valid_entry(entry: &LibraryEntry) -> bool {
    TitleId::parse(&entry.id) == Some(entry.title_id())
        && short(&entry.title)
        && entry.poster.as_deref().is_none_or(short)
        && valid_rating(entry.rating.map(i64::from))
        && entry
            .notes
            .as_ref()
            .is_none_or(|n| n.chars().count() <= MAX_NOTE_CHARS)
}

fn valid_progress(record: &ProgressRecord) -> Option<TitleId> {
    let id = TitleId::parse(&record.media_id)?;
    let fits = !matches!(id, TitleId::Show(_))
        && record.position_ms >= 0
        && record.duration_ms >= 0
        && valid_rating(record.rating);
    fits.then_some(id)
}

fn valid_line(line: &DiaryEntry) -> Option<TitleId> {
    let media = TitleId::parse(&line.media_id)?;
    let fits = TitleId::parse(&line.title_id) == Some(owner_of(media))
        && short(&line.title)
        && line.poster.as_deref().is_none_or(short)
        && valid_rating(line.rating.map(i64::from))
        && line
            .note
            .as_ref()
            .is_none_or(|n| n.chars().count() <= MAX_NOTE_CHARS);
    fits.then_some(media)
}

/// How many records a restore added or changed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Restored {
    pub titles: u64,
    pub progress: u64,
    pub diary: u64,
    pub list_items: u64,
    pub matches: u64,
}

impl Restored {
    pub fn total(self) -> u64 {
        self.titles + self.progress + self.diary + self.list_items + self.matches
    }
}

/// Tracked titles, where the backup's is newer.
async fn restore_library(db: &mut SqliteConnection, backup: &TrackerBackup) -> AppResult<u64> {
    let mut count = 0;
    for entry in backup
        .library
        .iter()
        .take(MAX_RECORDS)
        .filter(|e| valid_entry(e))
    {
        let changed = sqlx::query(
            "INSERT INTO title_library (id, kind, tmdb_id, title, year, poster, added_at, updated_at, status, rating, notes, rewatches, started_at, finished_at, remind) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, poster = excluded.poster, \
             added_at = MIN(title_library.added_at, excluded.added_at), updated_at = excluded.updated_at, status = excluded.status, \
             rating = excluded.rating, notes = excluded.notes, rewatches = excluded.rewatches, started_at = excluded.started_at, \
             finished_at = excluded.finished_at, remind = excluded.remind \
             WHERE excluded.updated_at > title_library.updated_at",
        )
        .bind(&entry.id)
        .bind(entry.kind.as_str())
        .bind(i64::try_from(entry.tmdb).unwrap_or(i64::MAX))
        .bind(&entry.title)
        .bind(entry.year.map(i64::from))
        .bind(&entry.poster)
        .bind(entry.added_at)
        .bind(entry.updated_at)
        .bind(entry.status.as_str())
        .bind(entry.rating.map(i64::from))
        .bind(&entry.notes)
        .bind(i64::from(entry.rewatches))
        .bind(entry.started_at)
        .bind(entry.finished_at)
        .bind(entry.remind)
        .execute(&mut *db)
        .await?
        .rows_affected();
        count += changed;
    }
    Ok(count)
}

/// Movie and episode progress, where the backup's is newer; a watched mark is never lost.
async fn restore_progress(db: &mut SqliteConnection, backup: &TrackerBackup) -> AppResult<u64> {
    let mut count = 0;
    for (record, id) in backup
        .progress
        .iter()
        .take(MAX_RECORDS)
        .filter_map(|r| valid_progress(r).map(|id| (r, id)))
    {
        let (kind, tmdb, season, episode) = match id {
            TitleId::Movie(tmdb) => ("movie", tmdb, None, None),
            TitleId::Episode {
                show,
                season,
                episode,
            } => ("episode", show, Some(season), Some(episode)),
            TitleId::Show(_) => continue,
        };
        let changed = sqlx::query(
            "INSERT INTO title_progress (media_id, kind, tmdb_id, season, episode, position_ms, duration_ms, watched, updated_at, rating, dismissed_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(media_id) DO UPDATE SET position_ms = excluded.position_ms, duration_ms = excluded.duration_ms, \
             watched = MAX(title_progress.watched, excluded.watched), updated_at = excluded.updated_at, \
             rating = COALESCE(excluded.rating, title_progress.rating), dismissed_at = excluded.dismissed_at \
             WHERE excluded.updated_at > title_progress.updated_at",
        )
        .bind(&record.media_id)
        .bind(kind)
        .bind(i64::try_from(tmdb).unwrap_or(i64::MAX))
        .bind(season.map(i64::from))
        .bind(episode.map(i64::from))
        .bind(record.position_ms)
        .bind(record.duration_ms)
        .bind(record.watched)
        .bind(record.updated_at)
        .bind(record.rating)
        .bind(record.dismissed_at)
        .execute(&mut *db)
        .await?
        .rows_affected();
        count += changed;
    }
    Ok(count)
}

/// Diary lines not here yet.
async fn restore_diary(db: &mut SqliteConnection, backup: &TrackerBackup) -> AppResult<u64> {
    let mut count = 0;
    for (line, media) in backup
        .diary
        .iter()
        .take(MAX_RECORDS)
        .filter_map(|l| valid_line(l).map(|m| (l, m)))
    {
        let present: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM title_diary WHERE media_id = ? AND created_at = ? AND source = ? LIMIT 1",
        )
        .bind(&line.media_id)
        .bind(line.created_at)
        .bind(line.source.as_str())
        .fetch_optional(&mut *db)
        .await?;
        if present.is_some() {
            continue;
        }
        let new = diary::NewDiary {
            media,
            title: line.title.clone(),
            poster: line.poster.clone(),
            episodes: line.episodes,
            watched_at: line.watched_at,
            rewatch: line.rewatch,
            rating: line.rating,
            note: line.note.clone(),
            source: line.source,
        };
        diary::diary_add(&mut *db, &new, line.created_at).await?;
        count += 1;
    }
    Ok(count)
}

/// Lists by name: a list already here gets the titles it lacks, at its end.
async fn restore_lists(
    db: &mut SqliteConnection,
    backup: &TrackerBackup,
    now: i64,
) -> AppResult<u64> {
    let mut count = 0;
    for list in backup.lists.iter().take(MAX_LISTS) {
        let name = list.name.trim();
        if name.is_empty() || name.chars().count() > MAX_LIST_NAME_CHARS {
            continue;
        }
        let items: Vec<_> = list
            .items
            .iter()
            .take(MAX_RECORDS)
            .filter(|i| {
                i.checked_id().is_some() && short(&i.title) && i.poster.as_deref().is_none_or(short)
            })
            .cloned()
            .collect();
        let id = lists::find_or_create(&mut *db, name, list.created_at).await?;
        if let Some(rules) = list.rules.as_ref().filter(|r| r.validate().is_ok()) {
            lists::set_rules(&mut *db, id, Some(rules), now).await?;
        }
        count += lists::add(&mut *db, id, &items, now).await?;
    }
    Ok(count)
}

/// File matches, where the backup's is newer.
async fn restore_matches(db: &mut SqliteConnection, backup: &TrackerBackup) -> AppResult<u64> {
    let mut count = 0;
    for found in backup.matches.iter().take(MAX_RECORDS) {
        let media_ok = found.media_id.as_deref().is_none_or(|id| {
            matches!(
                TitleId::parse(id),
                Some(TitleId::Movie(_) | TitleId::Episode { .. })
            )
        });
        if crate::local_media::is_local_id(&found.file_id)
            && media_ok
            && short(&found.title)
            && found.poster.as_deref().is_none_or(short)
            && local_matches::restore(&mut *db, found).await?
        {
            count += 1;
        }
    }
    Ok(count)
}

/// Merges a backup into this profile's tracker in one transaction.
pub async fn restore(pool: &SqlitePool, backup: &TrackerBackup) -> AppResult<Restored> {
    let mut tx = pool.begin().await?;
    let restored = Restored {
        titles: restore_library(&mut tx, backup).await?,
        progress: restore_progress(&mut tx, backup).await?,
        diary: restore_diary(&mut tx, backup).await?,
        list_items: restore_lists(&mut tx, backup, chrono::Utc::now().timestamp_millis()).await?,
        matches: restore_matches(&mut tx, backup).await?,
    };
    tx.commit().await?;
    Ok(restored)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::title_diary::{DiarySource, NewDiary};
    use crate::titles::model::TitleKind;
    use crate::titles::tracker::TrackStatus;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn matrix(status: TrackStatus, updated_at: i64) -> LibraryEntry {
        LibraryEntry {
            status,
            updated_at,
            added_at: 1,
            ..LibraryEntry::untracked(TitleKind::Movie, 603, "The Matrix".into(), Some(1999), None)
        }
    }

    #[tokio::test]
    async fn the_newer_side_wins_and_bad_records_are_skipped() {
        let pool = pool().await;
        store::library_put(&pool, &matrix(TrackStatus::Watching, 0), 10)
            .await
            .unwrap();
        let backup = TrackerBackup {
            version: BACKUP_VERSION,
            library: vec![
                // Older than what is here: kept out.
                matrix(TrackStatus::Dropped, 5),
                LibraryEntry {
                    rating: Some(11),
                    ..LibraryEntry::untracked(TitleKind::Tv, 1396, "Bad".into(), None, None)
                },
                LibraryEntry {
                    id: "title:t603".into(),
                    ..matrix(TrackStatus::Plan, 50)
                },
            ],
            progress: vec![
                ProgressRecord {
                    media_id: "title:e1396:1:1".into(),
                    position_ms: 0,
                    duration_ms: 0,
                    watched: true,
                    updated_at: 3,
                    rating: Some(8),
                    dismissed_at: None,
                },
                ProgressRecord {
                    media_id: "title:t1396".into(),
                    position_ms: 0,
                    duration_ms: 0,
                    watched: true,
                    updated_at: 3,
                    rating: None,
                    dismissed_at: None,
                },
            ],
            diary: Vec::new(),
            lists: Vec::new(),
            matches: Vec::new(),
        };
        let restored = restore(&pool, &backup).await.unwrap();
        assert_eq!((restored.titles, restored.progress), (0, 1));
        let entry = store::library_get(&pool, TitleId::Movie(603))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(entry.status, TrackStatus::Watching);
        assert_eq!(store::library(&pool).await.unwrap().len(), 1);

        let newer = TrackerBackup {
            library: vec![matrix(TrackStatus::Completed, 99)],
            ..TrackerBackup::default()
        };
        assert_eq!(restore(&pool, &newer).await.unwrap().titles, 1);
        let entry = store::library_get(&pool, TitleId::Movie(603))
            .await
            .unwrap()
            .unwrap();
        assert_eq!((entry.status, entry.added_at), (TrackStatus::Completed, 1));
    }

    #[tokio::test]
    async fn export_then_restore_copies_everything_once() {
        let source = pool().await;
        store::library_put(&source, &matrix(TrackStatus::Completed, 0), 10)
            .await
            .unwrap();
        diary::diary_add(
            &source,
            &NewDiary {
                media: TitleId::Movie(603),
                title: "The Matrix".into(),
                poster: None,
                episodes: None,
                watched_at: Some(7),
                rewatch: true,
                rating: Some(10),
                note: Some("again".into()),
                source: DiarySource::Manual,
            },
            7,
        )
        .await
        .unwrap();
        let mut db = source.acquire().await.unwrap();
        let list = lists::create(&mut db, "Weekend", 3).await.unwrap();
        let matrix_item = lists::ListItem {
            id: "title:m603".into(),
            kind: TitleKind::Movie,
            tmdb: 603,
            title: "The Matrix".into(),
            year: Some(1999),
            poster: None,
            added_at: 4,
        };
        lists::add(&mut db, list.id, std::slice::from_ref(&matrix_item), 4)
            .await
            .unwrap();
        drop(db);
        local_matches::put(
            &source,
            &LocalMatch {
                file_id: "local_0123456789abcdef".into(),
                media_id: Some("title:m603".into()),
                title: "The Matrix".into(),
                year: Some(1999),
                poster: None,
                confidence: local_matches::Confidence::Sure,
                confirmed: true,
                modified_ms: 1,
                matched_at: 5,
            },
        )
        .await
        .unwrap();
        let backup = export(&source).await.unwrap();
        let text = serde_json::to_string(&backup).unwrap();
        let read: TrackerBackup = serde_json::from_str(&text).unwrap();

        let target = pool().await;
        let first = restore(&target, &read).await.unwrap();
        assert_eq!((first.diary, first.list_items, first.matches), (1, 1, 1));
        let again = restore(&target, &read).await.unwrap();
        assert_eq!((again.diary, again.list_items, again.matches), (0, 0, 0));
        let restored_lists = lists::lists(&target).await.unwrap();
        assert_eq!(
            restored_lists
                .iter()
                .map(|l| (l.name.as_str(), l.count))
                .collect::<Vec<_>>(),
            [("Weekend", 1)]
        );
        assert_eq!(
            lists::items(&target, restored_lists[0].id).await.unwrap(),
            [matrix_item]
        );
        let lines = diary::diary_all(&target).await.unwrap();
        assert_eq!(
            (lines[0].rewatch, lines[0].rating, lines[0].note.as_deref()),
            (true, Some(10), Some("again"))
        );
    }
}

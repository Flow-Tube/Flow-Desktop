//! The Movies & TV diary: one line per watch, newest first. Lines copy the title and poster, so
//! they outlive the title leaving the library. Per profile, never synced.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use crate::errors::{AppError, AppResult};
use crate::titles::id::TitleId;
use crate::titles::model::TitleKind;
use crate::titles::tracker::{check_rating, clean_note, owner_of};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiarySource {
    /// Reached the watched line in the player.
    Play,
    /// Marked by hand, or written in the diary.
    Manual,
    /// Many episodes marked at once ("I've seen this show").
    Bulk,
    /// Played from the viewer's own files.
    File,
}

impl DiarySource {
    fn as_str(self) -> &'static str {
        match self {
            Self::Play => "play",
            Self::Manual => "manual",
            Self::Bulk => "bulk",
            Self::File => "file",
        }
    }

    fn parse(text: &str) -> Option<Self> {
        [Self::Play, Self::Manual, Self::Bulk, Self::File]
            .into_iter()
            .find(|s| s.as_str() == text)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaryEntry {
    pub id: i64,
    /// The movie or episode; the show for a bulk mark.
    pub media_id: String,
    /// The movie, or the episode's show.
    pub title_id: String,
    pub kind: TitleKind,
    pub tmdb: u64,
    pub title: String,
    pub poster: Option<String>,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    /// How many episodes a bulk mark covered.
    pub episodes: Option<u32>,
    /// `None`: watched before, date unknown.
    pub watched_at: Option<i64>,
    pub rewatch: bool,
    pub rating: Option<u8>,
    pub note: Option<String>,
    pub source: DiarySource,
    pub created_at: i64,
}

/// A line to add.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewDiary {
    pub media: TitleId,
    pub title: String,
    pub poster: Option<String>,
    pub episodes: Option<u32>,
    pub watched_at: Option<i64>,
    pub rewatch: bool,
    pub rating: Option<u8>,
    pub note: Option<String>,
    pub source: DiarySource,
}

#[derive(sqlx::FromRow)]
struct DiaryRow {
    id: i64,
    media_id: String,
    title_id: String,
    title: String,
    poster: Option<String>,
    season: Option<i64>,
    episode: Option<i64>,
    episodes: Option<i64>,
    watched_at: Option<i64>,
    rewatch: bool,
    rating: Option<i64>,
    note: Option<String>,
    source: String,
    created_at: i64,
}

const DIARY_COLUMNS: &str = "id, media_id, title_id, title, poster, season, episode, episodes, watched_at, rewatch, rating, note, source, created_at";

fn diary_entry(row: DiaryRow) -> Option<DiaryEntry> {
    let (kind, tmdb) = match TitleId::parse(&row.title_id)? {
        TitleId::Movie(tmdb) => (TitleKind::Movie, tmdb),
        TitleId::Show(tmdb) => (TitleKind::Tv, tmdb),
        TitleId::Episode { .. } => return None,
    };
    Some(DiaryEntry {
        id: row.id,
        media_id: row.media_id,
        title_id: row.title_id,
        kind,
        tmdb,
        title: row.title,
        poster: row.poster,
        season: row.season.and_then(|s| u32::try_from(s).ok()),
        episode: row.episode.and_then(|e| u32::try_from(e).ok()),
        episodes: row.episodes.and_then(|e| u32::try_from(e).ok()),
        watched_at: row.watched_at,
        rewatch: row.rewatch,
        rating: row.rating.and_then(|r| u8::try_from(r).ok()),
        note: row.note,
        source: DiarySource::parse(&row.source)?,
        created_at: row.created_at,
    })
}

pub async fn diary_add<'e>(
    db: impl sqlx::SqliteExecutor<'e>,
    line: &NewDiary,
    now: i64,
) -> AppResult<i64> {
    check_rating(line.rating)?;
    let (season, episode) = match line.media {
        TitleId::Episode {
            season, episode, ..
        } => (Some(season), Some(episode)),
        _ => (None, None),
    };
    let id = sqlx::query(
        "INSERT INTO title_diary (media_id, title_id, title, poster, season, episode, episodes, watched_at, rewatch, rating, note, source, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(line.media.to_string())
    .bind(owner_of(line.media).to_string())
    .bind(&line.title)
    .bind(&line.poster)
    .bind(season.map(i64::from))
    .bind(episode.map(i64::from))
    .bind(line.episodes.map(i64::from))
    .bind(line.watched_at)
    .bind(line.rewatch)
    .bind(line.rating.map(i64::from))
    .bind(&line.note)
    .bind(line.source.as_str())
    .bind(now)
    .execute(db)
    .await?
    .last_insert_rowid();
    Ok(id)
}

/// Which lines a diary page shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiaryKind {
    #[default]
    All,
    Movies,
    Episodes,
}

/// Newest first; undated lines ("watched before") after every dated one.
pub async fn diary(
    pool: &SqlitePool,
    kind: DiaryKind,
    title: Option<TitleId>,
    offset: u32,
    limit: u32,
) -> AppResult<Vec<DiaryEntry>> {
    let kind_filter = match kind {
        DiaryKind::All => "",
        DiaryKind::Movies => " AND title_id LIKE 'title:m%'",
        DiaryKind::Episodes => " AND title_id LIKE 'title:t%'",
    };
    let rows: Vec<DiaryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {DIARY_COLUMNS} FROM title_diary WHERE (? IS NULL OR title_id = ?){kind_filter} \
         ORDER BY watched_at IS NULL, watched_at DESC, created_at DESC, id DESC LIMIT ? OFFSET ?"
    )))
    .bind(title.map(|t| t.to_string()))
    .bind(title.map(|t| t.to_string()))
    .bind(i64::from(limit))
    .bind(i64::from(offset))
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().filter_map(diary_entry).collect())
}

/// Every line, oldest first, for backups and the year in review.
#[cfg(test)]
pub async fn diary_all(pool: &SqlitePool) -> AppResult<Vec<DiaryEntry>> {
    let rows: Vec<DiaryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {DIARY_COLUMNS} FROM title_diary ORDER BY created_at, id"
    )))
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().filter_map(diary_entry).collect())
}

pub async fn diary_get(pool: &SqlitePool, id: i64) -> AppResult<Option<DiaryEntry>> {
    let row: Option<DiaryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {DIARY_COLUMNS} FROM title_diary WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row.and_then(diary_entry))
}

/// Whether a line for this movie or episode was added since `since` (the same viewing).
pub async fn diary_logged_since<'e>(
    db: impl sqlx::SqliteExecutor<'e>,
    media: TitleId,
    since: i64,
) -> AppResult<bool> {
    let found: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM title_diary WHERE media_id = ? AND created_at >= ? LIMIT 1",
    )
    .bind(media.to_string())
    .bind(since)
    .fetch_optional(db)
    .await?;
    Ok(found.is_some())
}

/// Changes a line's date, rating and note.
pub async fn diary_edit(
    pool: &SqlitePool,
    id: i64,
    watched_at: Option<i64>,
    rating: Option<u8>,
    note: Option<String>,
) -> AppResult<()> {
    check_rating(rating)?;
    let note = clean_note(note)?;
    let changed =
        sqlx::query("UPDATE title_diary SET watched_at = ?, rating = ?, note = ? WHERE id = ?")
            .bind(watched_at)
            .bind(rating.map(i64::from))
            .bind(note)
            .bind(id)
            .execute(pool)
            .await?
            .rows_affected();
    if changed == 0 {
        return Err(AppError::Validation("That diary line is gone".into()));
    }
    Ok(())
}

pub async fn diary_remove<'e>(db: impl sqlx::SqliteExecutor<'e>, id: i64) -> AppResult<()> {
    sqlx::query("DELETE FROM title_diary WHERE id = ?")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

/// Takes back the hand-written lines of movies or episodes marked unwatched again.
pub async fn diary_remove_manual(pool: &SqlitePool, media: &[TitleId]) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for id in media {
        sqlx::query("DELETE FROM title_diary WHERE media_id = ? AND source = 'manual'")
            .bind(id.to_string())
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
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

    fn line(media: TitleId, watched_at: Option<i64>) -> NewDiary {
        NewDiary {
            media,
            title: "Frieren".into(),
            poster: None,
            episodes: None,
            watched_at,
            rewatch: false,
            rating: None,
            note: None,
            source: DiarySource::Play,
        }
    }

    #[tokio::test]
    async fn the_diary_is_newest_first_with_undated_lines_last() {
        let pool = pool().await;
        let episode = TitleId::Episode {
            show: 209_867,
            season: 1,
            episode: 12,
        };
        diary_add(&pool, &line(TitleId::Show(1396), None), 1)
            .await
            .unwrap();
        diary_add(&pool, &line(episode, Some(200)), 2)
            .await
            .unwrap();
        diary_add(&pool, &line(TitleId::Movie(693_134), Some(300)), 3)
            .await
            .unwrap();
        let all = diary(&pool, DiaryKind::All, None, 0, 50).await.unwrap();
        assert_eq!(
            all.iter().map(|l| l.media_id.as_str()).collect::<Vec<_>>(),
            ["title:m693134", "title:e209867:1:12", "title:t1396"]
        );
        assert_eq!(all[1].title_id, "title:t209867");
        assert_eq!((all[1].season, all[1].episode), (Some(1), Some(12)));
        let movies = diary(&pool, DiaryKind::Movies, None, 0, 50).await.unwrap();
        assert_eq!(movies.len(), 1);
        let show = diary(&pool, DiaryKind::All, Some(TitleId::Show(209_867)), 0, 50)
            .await
            .unwrap();
        assert_eq!(show.len(), 1);
        assert_eq!(
            diary(&pool, DiaryKind::All, None, 2, 50)
                .await
                .unwrap()
                .len(),
            1
        );
    }

    #[tokio::test]
    async fn lines_are_edited_and_hand_marks_taken_back() {
        let pool = pool().await;
        let movie = TitleId::Movie(603);
        let played = diary_add(&pool, &line(movie, Some(10)), 10).await.unwrap();
        let mut manual = line(movie, Some(20));
        manual.source = DiarySource::Manual;
        diary_add(&pool, &manual, 20).await.unwrap();
        assert!(diary_logged_since(&pool, movie, 15).await.unwrap());
        assert!(!diary_logged_since(&pool, movie, 25).await.unwrap());

        diary_edit(&pool, played, Some(5), Some(9), Some("  again  ".into()))
            .await
            .unwrap();
        let edited = diary_get(&pool, played).await.unwrap().unwrap();
        assert_eq!(
            (edited.watched_at, edited.rating, edited.note.as_deref()),
            (Some(5), Some(9), Some("again"))
        );
        assert!(
            diary_edit(&pool, played, None, Some(11), None)
                .await
                .is_err()
        );
        assert!(diary_edit(&pool, 999, None, None, None).await.is_err());

        diary_remove_manual(&pool, &[movie]).await.unwrap();
        let left = diary_all(&pool).await.unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].source, DiarySource::Play);
        diary_remove(&pool, played).await.unwrap();
        assert!(diary_all(&pool).await.unwrap().is_empty());
    }
}

//! Which movie or episode each local video file is (Phase 5), in the active profile's database.
//! In master backups through `titles::backup`, never synced.

use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};

use crate::errors::AppResult;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Confidence {
    /// Matched without asking: the exact name, and the year or the episode agree.
    Sure,
    /// The best guess, waiting in the review list.
    Likely,
    /// Nothing found.
    None,
}

impl Confidence {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Sure => "sure",
            Self::Likely => "likely",
            Self::None => "none",
        }
    }

    fn parse(text: &str) -> Self {
        match text {
            "sure" => Self::Sure,
            "likely" => Self::Likely,
            _ => Self::None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMatch {
    pub file_id: String,
    /// `None`: no title, or the viewer said the file isn't one.
    pub media_id: Option<String>,
    pub title: String,
    pub year: Option<u16>,
    pub poster: Option<String>,
    pub confidence: Confidence,
    /// The viewer confirmed or picked it, so it is never matched again.
    pub confirmed: bool,
    pub modified_ms: i64,
    pub matched_at: i64,
}

impl LocalMatch {
    /// Plays of this file count for its title: the viewer confirmed it or the match is sure.
    pub fn counts(&self) -> bool {
        self.media_id.is_some() && (self.confirmed || self.confidence == Confidence::Sure)
    }
}

type Row = (
    String,
    Option<String>,
    String,
    Option<i64>,
    Option<String>,
    String,
    bool,
    i64,
    i64,
);

macro_rules! columns {
    () => {
        "file_id, media_id, title, year, poster, confidence, confirmed, modified_ms, matched_at"
    };
}

fn from_row(row: Row) -> LocalMatch {
    let (file_id, media_id, title, year, poster, confidence, confirmed, modified_ms, matched_at) =
        row;
    LocalMatch {
        file_id,
        media_id,
        title,
        year: year.and_then(|y| u16::try_from(y).ok()),
        poster,
        confidence: Confidence::parse(&confidence),
        confirmed,
        modified_ms,
        matched_at,
    }
}

pub async fn all(pool: &SqlitePool) -> AppResult<Vec<LocalMatch>> {
    let rows: Vec<Row> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM title_local_matches ORDER BY matched_at DESC"
    ))
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(from_row).collect())
}

pub async fn for_file(pool: &SqlitePool, file_id: &str) -> AppResult<Option<LocalMatch>> {
    let row: Option<Row> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM title_local_matches WHERE file_id = ?"
    ))
    .bind(file_id)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(from_row))
}

/// The files that count for a movie or episode (confirmed, or sure), the viewer's picks first.
#[cfg(feature = "media-ext")]
pub async fn for_media(pool: &SqlitePool, media_id: &str) -> AppResult<Vec<LocalMatch>> {
    let rows: Vec<Row> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM title_local_matches WHERE media_id = ? AND (confirmed = 1 OR confidence = 'sure') \
         ORDER BY confirmed DESC, matched_at DESC"
    ))
    .bind(media_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(from_row).collect())
}

/// Writes a match. A confirmed row is only replaced by another confirmed one, so a rescan never
/// undoes the viewer's choice.
pub async fn put(pool: &SqlitePool, found: &LocalMatch) -> AppResult<()> {
    sqlx::query(concat!(
        "INSERT INTO title_local_matches (",
        columns!(),
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(file_id) DO UPDATE SET media_id = excluded.media_id, title = excluded.title, \
         year = excluded.year, poster = excluded.poster, confidence = excluded.confidence, \
         confirmed = excluded.confirmed, modified_ms = excluded.modified_ms, matched_at = excluded.matched_at \
         WHERE excluded.confirmed = 1 OR title_local_matches.confirmed = 0"
    ))
    .bind(&found.file_id)
    .bind(&found.media_id)
    .bind(&found.title)
    .bind(found.year.map(i64::from))
    .bind(&found.poster)
    .bind(found.confidence.as_str())
    .bind(found.confirmed)
    .bind(found.modified_ms)
    .bind(found.matched_at)
    .execute(pool)
    .await?;
    Ok(())
}

/// Restores a backup's row unless this profile has a newer one.
pub async fn restore(db: &mut SqliteConnection, found: &LocalMatch) -> AppResult<bool> {
    let done = sqlx::query(concat!(
        "INSERT INTO title_local_matches (",
        columns!(),
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(file_id) DO UPDATE SET media_id = excluded.media_id, title = excluded.title, \
         year = excluded.year, poster = excluded.poster, confidence = excluded.confidence, \
         confirmed = excluded.confirmed, modified_ms = excluded.modified_ms, matched_at = excluded.matched_at \
         WHERE excluded.matched_at > title_local_matches.matched_at"
    ))
    .bind(&found.file_id)
    .bind(&found.media_id)
    .bind(&found.title)
    .bind(found.year.map(i64::from))
    .bind(&found.poster)
    .bind(found.confidence.as_str())
    .bind(found.confirmed)
    .bind(found.modified_ms)
    .bind(found.matched_at)
    .execute(db)
    .await?;
    Ok(done.rows_affected() > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn row(confidence: Confidence, confirmed: bool, at: i64) -> LocalMatch {
        LocalMatch {
            file_id: "local_0123456789abcdef".into(),
            media_id: Some("title:m329865".into()),
            title: "Arrival".into(),
            year: Some(2016),
            poster: None,
            confidence,
            confirmed,
            modified_ms: 1,
            matched_at: at,
        }
    }

    #[tokio::test]
    async fn a_confirmed_match_outlives_a_rescan() {
        let pool = pool().await;
        put(&pool, &row(Confidence::Likely, false, 1))
            .await
            .unwrap();
        put(&pool, &row(Confidence::Sure, true, 2)).await.unwrap();
        let mut guess = row(Confidence::None, false, 3);
        guess.media_id = None;
        put(&pool, &guess).await.unwrap();
        let kept = all(&pool).await.unwrap();
        assert_eq!(kept.len(), 1);
        assert!(kept[0].confirmed && kept[0].counts());
        assert!(
            for_file(&pool, "local_0123456789abcdef")
                .await
                .unwrap()
                .is_some()
        );
        let mut db = pool.acquire().await.unwrap();
        assert!(
            !restore(&mut db, &row(Confidence::Likely, false, 1))
                .await
                .unwrap()
        );
        assert!(!row(Confidence::Likely, false, 1).counts());
    }
}

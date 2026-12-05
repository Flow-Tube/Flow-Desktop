//! Writes matched rows into the profile as one journalled import (Q1, Q2, Q4): it fills gaps and
//! never replaces the viewer's own status, rating or notes; dated watches become diary lines;
//! undated ones only mark the title watched.

use sqlx::{SqliteConnection, SqlitePool};

use super::{ImportRow, ImportSource, RowKind};
use crate::db::title_diary::{DiarySource, NewDiary};
use crate::db::title_imports::{ImportRecord, Journal};
use crate::db::title_lists::ListItem;
use crate::db::titles::{LibraryEntry, library_get};
use crate::errors::AppResult;
use crate::titles::id::TitleId;
use crate::titles::model::{TitleKind, TitleSummary};
use crate::titles::tracker::TrackStatus;

/// Where a row goes.
#[derive(Debug, Clone)]
pub struct Target {
    pub title: TitleSummary,
    pub episode: Option<(u32, u32)>,
    pub cour: Option<(u32, u32)>,
}

/// An anime entry claiming more episodes than this is a typo.
const MAX_COUR_EPISODES: u32 = 2_000;

fn tracks(row: &ImportRow) -> bool {
    row.status.is_some()
        || row.watchlist
        || row.watched
        || row.rating.is_some()
        || !row.watches.is_empty()
        || !row.episodes.is_empty()
        || row.anime_watched.is_some()
}

/// The status a newly tracked title starts with.
fn first_status(row: &ImportRow, kind: TitleKind) -> TrackStatus {
    if let Some(status) = row.status {
        return status;
    }
    let seen = row.watched || !row.watches.is_empty() || row.rating.is_some();
    match kind {
        TitleKind::Movie if seen => TrackStatus::Completed,
        TitleKind::Tv if seen || !row.episodes.is_empty() || row.anime_watched.is_some() => {
            TrackStatus::Watching
        }
        _ => TrackStatus::Plan,
    }
}

/// The row's own fields where the library has none (Q1).
fn filled(before: Option<&LibraryEntry>, row: &ImportRow, title: &TitleSummary) -> LibraryEntry {
    let mut entry = before.cloned().unwrap_or_else(|| {
        let mut new = LibraryEntry::untracked(
            title.kind,
            title.tmdb,
            title.title.clone(),
            title.year,
            title.poster.clone(),
        );
        new.status = first_status(row, title.kind);
        new
    });
    // An episode's rating is the episode's, not the show's.
    if row.kind != Some(RowKind::Episode) {
        entry.rating = entry.rating.or(row.rating);
    }
    if entry.notes.is_none() {
        entry.notes.clone_from(&row.notes);
    }
    if entry.rewatches == 0 {
        entry.rewatches = row.rewatches.unwrap_or(0);
    }
    entry.started_at = entry.started_at.or(row.started_at);
    entry.finished_at = entry.finished_at.or(row.finished_at);
    entry
}

fn diary_line(title: &TitleSummary, media: TitleId, at: Option<i64>) -> NewDiary {
    NewDiary {
        media,
        title: title.title.clone(),
        poster: title.poster.clone(),
        episodes: None,
        watched_at: at,
        rewatch: false,
        rating: None,
        note: None,
        source: DiarySource::Manual,
    }
}

async fn write_row(
    db: &mut SqliteConnection,
    journal: &mut Journal,
    row: &ImportRow,
    target: &Target,
    now: i64,
) -> AppResult<()> {
    let title = &target.title;
    let owner = match title.kind {
        TitleKind::Movie => TitleId::Movie(title.tmdb),
        TitleKind::Tv => TitleId::Show(title.tmdb),
    };
    if tracks(row) {
        let before = library_get(&mut *db, owner).await?;
        let entry = filled(before.as_ref(), row, title);
        journal.library(db, before.as_ref(), &entry, now).await?;
    }
    match title.kind {
        TitleKind::Movie => {
            let finished = row.status == Some(TrackStatus::Completed);
            if row.watched || finished || !row.watches.is_empty() {
                journal.watched(db, owner, None, now).await?;
            }
            for watch in &row.watches {
                let mut line = diary_line(title, owner, watch.at);
                line.rewatch = watch.rewatch;
                line.rating = watch.rating;
                line.note.clone_from(&watch.note);
                journal.diary(db, &line, now).await?;
            }
            // Watched on the day it was rated (IMDb), or finished on a day (MyAnimeList).
            if row.watches.is_empty()
                && let Some(at) = row.finished_at.filter(|_| row.watched || finished)
            {
                let mut line = diary_line(title, owner, Some(at));
                line.rating = row.rating;
                journal.diary(db, &line, now).await?;
            }
        }
        TitleKind::Tv => {
            let show = title.tmdb;
            let mut episodes: Vec<(u32, u32, Option<i64>, Option<u8>)> = row
                .episodes
                .iter()
                .map(|e| (e.season, e.episode, e.at, e.rating))
                .collect();
            if let Some((season, episode)) = target.episode {
                episodes.push((season, episode, row.finished_at, row.rating));
            }
            if let (Some((season, before)), Some(count)) = (target.cour, row.anime_watched) {
                let count = count.min(MAX_COUR_EPISODES);
                episodes.extend((1..=count).map(|n| (season, before + n, None, None)));
            }
            for (season, episode, at, rating) in episodes {
                if episode == 0 {
                    continue;
                }
                let id = TitleId::Episode {
                    show,
                    season,
                    episode,
                };
                journal.watched(db, id, rating, now).await?;
                if at.is_some() {
                    let mut line = diary_line(title, id, at);
                    line.rating = rating;
                    journal.diary(db, &line, now).await?;
                }
            }
        }
    }
    for name in &row.lists {
        let name = name.trim();
        if name.is_empty() {
            continue;
        }
        let list = journal.list(db, name, now).await?;
        let item = ListItem {
            id: owner.to_string(),
            kind: title.kind,
            tmdb: title.tmdb,
            title: title.title.clone(),
            year: title.year,
            poster: title.poster.clone(),
            added_at: 0,
        };
        journal.list_item(db, list, &item, now).await?;
    }
    Ok(())
}

/// Writes every matched row as one import, in one transaction.
pub async fn apply(
    pool: &SqlitePool,
    source: ImportSource,
    file_name: &str,
    rows: &[(&ImportRow, Target)],
    now: i64,
) -> AppResult<ImportRecord> {
    let mut tx = pool.begin().await?;
    let mut journal = Journal::start(&mut tx, source.as_str(), file_name, now).await?;
    for (row, target) in rows {
        write_row(&mut tx, &mut journal, row, target, now).await?;
    }
    journal.finish(&mut tx).await?;
    tx.commit().await?;
    Ok(ImportRecord {
        id: journal.id,
        source: source.as_str().to_string(),
        file_name: file_name.to_string(),
        titles: journal.counts.titles,
        episodes: journal.counts.episodes,
        diary: journal.counts.diary,
        lists: journal.counts.lists,
        created_at: now,
        undone_at: None,
    })
}

#[cfg(test)]
mod tests {
    use super::super::{EpisodeWatch, Watch};
    use super::*;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    fn summary(kind: TitleKind, tmdb: u64, title: &str) -> TitleSummary {
        TitleSummary {
            id: match kind {
                TitleKind::Movie => TitleId::Movie(tmdb),
                TitleKind::Tv => TitleId::Show(tmdb),
            }
            .to_string(),
            kind,
            tmdb,
            title: title.into(),
            original_title: title.into(),
            year: Some(2000),
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating: None,
        }
    }

    fn target(title: TitleSummary) -> Target {
        Target {
            title,
            episode: None,
            cour: None,
        }
    }

    #[tokio::test]
    #[allow(clippy::too_many_lines)]
    async fn movies_shows_and_cours_land_in_the_right_places() {
        let pool = pool().await;
        let mut own = LibraryEntry::untracked(TitleKind::Movie, 1, "Heat".into(), None, None);
        own.rating = Some(6);
        own.status = TrackStatus::Paused;
        crate::db::titles::library_put(&pool, &own, 1)
            .await
            .unwrap();

        let mut heat = ImportRow::kind_of(RowKind::Movie, "Heat", Some(1995));
        heat.rating = Some(9);
        heat.notes = Some("Great".into());
        heat.watches.push(Watch {
            at: Some(1_700_000_000_000),
            rewatch: true,
            rating: Some(9),
            note: None,
        });
        heat.lists.push("Favourites".into());
        let mut bb = ImportRow::kind_of(RowKind::Show, "Breaking Bad", None);
        bb.episodes.push(EpisodeWatch {
            season: 1,
            episode: 1,
            at: Some(1_700_000_000_000),
            rating: Some(8),
        });
        bb.episodes.push(EpisodeWatch {
            season: 1,
            episode: 2,
            at: None,
            rating: None,
        });
        let mut aot = ImportRow::kind_of(RowKind::Anime { movie: false }, "AoT 3 Part 2", None);
        aot.anime_watched = Some(3);
        aot.status = Some(TrackStatus::Completed);
        let rows = vec![
            (&heat, target(summary(TitleKind::Movie, 1, "Heat"))),
            (&bb, target(summary(TitleKind::Tv, 2, "Breaking Bad"))),
            (
                &aot,
                Target {
                    title: summary(TitleKind::Tv, 3, "Attack on Titan"),
                    episode: None,
                    cour: Some((3, 12)),
                },
            ),
        ];
        let record = apply(&pool, ImportSource::Letterboxd, "x.zip", &rows, 5)
            .await
            .unwrap();
        assert_eq!(
            (record.titles, record.episodes, record.diary, record.lists),
            (3, 5, 2, 1)
        );

        let kept = library_get(&pool, TitleId::Movie(1))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(kept.rating, Some(6), "the viewer's rating stays");
        assert_eq!(kept.status, TrackStatus::Paused);
        assert_eq!(kept.notes.as_deref(), Some("Great"));
        let show = library_get(&pool, TitleId::Show(2)).await.unwrap().unwrap();
        assert_eq!(show.status, TrackStatus::Watching);
        let cour: Vec<i64> = sqlx::query_scalar(
            "SELECT episode FROM title_progress WHERE tmdb_id = 3 AND season = 3 ORDER BY episode",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(cour, [13, 14, 15]);

        let again = apply(&pool, ImportSource::Letterboxd, "x.zip", &rows, 6)
            .await
            .unwrap();
        assert_eq!(
            (again.titles, again.episodes, again.diary, again.lists),
            (0, 0, 0, 0),
            "the same file twice changes nothing"
        );
        assert_eq!(
            crate::db::title_imports::imports(&pool)
                .await
                .unwrap()
                .len(),
            1,
            "an import that changed nothing isn't kept"
        );

        crate::db::title_imports::undo(&pool, record.id, 6)
            .await
            .unwrap();
        assert!(
            library_get(&pool, TitleId::Show(2))
                .await
                .unwrap()
                .is_none()
        );
        assert_eq!(
            library_get(&pool, TitleId::Movie(1))
                .await
                .unwrap()
                .unwrap(),
            {
                let mut back = own.clone();
                back.added_at = kept.added_at;
                back.updated_at = 6;
                back
            }
        );
    }
}

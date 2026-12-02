//! Keeps the tracker in step with the viewer: the changes they make by hand, and the status moves
//! that playing and marking cause (Q3). Playing a title that isn't tracked yet adds it as
//! Watching once it has been watched for a while, so Up next and the calendar know it.

use serde::Deserialize;
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::TitleKind;
use super::tmdb::Tmdb;
use super::tracker::{
    Activity, TrackStatus, check_rating, clean_note, ends_show, next_status, owner_of,
};
use crate::db::titles::{self as store, LibraryEntry, SavedProgress};
use crate::errors::{AppError, AppResult};

/// A title played this long without being tracked is added as Watching.
const ADD_AFTER_MS: i64 = 2 * 60_000;
const MAX_REWATCHES: u32 = 999;
/// Played titles adopted into the library per read, so a big history fills in over a few reads.
const ADOPT_PER_READ: i64 = 40;
const ADOPT_AT_ONCE: usize = 4;

/// One change the viewer makes to a tracked title.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TrackChange {
    Status { status: TrackStatus },
    Rating { rating: Option<u8> },
    Notes { notes: Option<String> },
    Remind { remind: Option<bool> },
    Rewatches { count: u32 },
}

/// Moves `entry` to `status`, noting when it was started and finished.
fn set_status(entry: &mut LibraryEntry, status: TrackStatus, now: i64) {
    if entry.status == status {
        return;
    }
    match status {
        TrackStatus::Watching => {
            entry.started_at.get_or_insert(now);
        }
        TrackStatus::Completed => {
            entry.started_at.get_or_insert(now);
            entry.finished_at = Some(now);
        }
        _ => {}
    }
    entry.status = status;
}

/// Applies the viewer's change, adding the title first when it isn't tracked: a rating means it
/// was seen (Completed), anything else starts as Plan to watch.
pub async fn track(
    pool: &SqlitePool,
    summary: &LibraryEntry,
    change: TrackChange,
    now: i64,
) -> AppResult<LibraryEntry> {
    let id = summary.title_id();
    if TitleId::parse(&summary.id) != Some(id) {
        return Err(AppError::Validation("Invalid title ID".into()));
    }
    let current = store::library_get(pool, id).await?;
    let mut next = current.clone().unwrap_or_else(|| {
        LibraryEntry::untracked(
            summary.kind,
            summary.tmdb,
            summary.title.clone(),
            summary.year,
            summary.poster.clone(),
        )
    });
    if current.is_none() && matches!(change, TrackChange::Rating { rating: Some(_) }) {
        set_status(&mut next, TrackStatus::Completed, now);
    }
    match change {
        TrackChange::Status { status } => set_status(&mut next, status, now),
        TrackChange::Rating { rating } => {
            check_rating(rating)?;
            next.rating = rating;
        }
        TrackChange::Notes { notes } => next.notes = clean_note(notes)?,
        TrackChange::Remind { remind } => next.remind = remind,
        TrackChange::Rewatches { count } => next.rewatches = count.min(MAX_REWATCHES),
    }
    store::library_put(pool, &next, now).await?;
    Ok(store::library_get(pool, id).await?.unwrap_or(next))
}

/// A title not tracked yet, from its (cached) TMDB details.
async fn untracked_from_tmdb(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    owner: TitleId,
) -> AppResult<LibraryEntry> {
    let summary = match owner {
        TitleId::Movie(id) => tmdb.movie(pool, id).await?.summary,
        TitleId::Show(id) => tmdb.show(pool, id).await?.summary,
        TitleId::Episode { .. } => {
            return Err(AppError::Validation("An episode isn't a title".into()));
        }
    };
    Ok(LibraryEntry::untracked(
        summary.kind,
        summary.tmdb,
        summary.title,
        summary.year,
        summary.poster,
    ))
}

/// Whether finishing `id` finishes its title: always for a movie, and for an episode when it is
/// the last of a show that has ended.
async fn finishes_title(tmdb: &Tmdb, pool: &SqlitePool, id: TitleId) -> bool {
    match id {
        TitleId::Movie(_) => true,
        TitleId::Show(_) => false,
        TitleId::Episode {
            show,
            season,
            episode,
        } => tmdb.show(pool, show).await.is_ok_and(|details| {
            ends_show(
                &details.status,
                details.last_episode.map(|e| (e.season, e.episode)),
                season,
                episode,
            )
        }),
    }
}

/// Moves `owner`'s status for `activity`, adding it when `add` and it isn't tracked yet.
async fn apply_activity(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    owner: TitleId,
    activity: Activity,
    add: bool,
    rewatched_movie: bool,
    now: i64,
) -> AppResult<()> {
    let current = store::library_get(pool, owner).await?;
    let mut next = match &current {
        Some(entry) => entry.clone(),
        None if add => untracked_from_tmdb(tmdb, pool, owner).await?,
        None => return Ok(()),
    };
    if rewatched_movie && next.status == TrackStatus::Completed {
        next.rewatches = (next.rewatches + 1).min(MAX_REWATCHES);
    }
    set_status(
        &mut next,
        next_status(current.as_ref().map(|c| c.status), activity),
        now,
    );
    if current.as_ref() != Some(&next) {
        store::library_put(pool, &next, now).await?;
    }
    Ok(())
}

/// After the player saved a position: Plan to watch becomes Watching, the end of a movie or of an
/// ended show's last episode makes it Completed, and a finished movie seen before counts a rewatch.
pub async fn after_progress(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    id: TitleId,
    position_ms: i64,
    saved: SavedProgress,
    now: i64,
) -> AppResult<()> {
    let activity = if saved.finished_now {
        Activity::Finished {
            ends_title: finishes_title(tmdb, pool, id).await,
        }
    } else {
        Activity::Played
    };
    let add = saved.finished_now || position_ms >= ADD_AFTER_MS;
    let rewatched_movie =
        saved.finished_now && saved.was_watched && matches!(id, TitleId::Movie(_));
    apply_activity(
        tmdb,
        pool,
        owner_of(id),
        activity,
        add,
        rewatched_movie,
        now,
    )
    .await
}

/// After movies or episodes were marked watched by hand: the same moves as finishing them.
pub async fn after_marks(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    ids: &[TitleId],
    now: i64,
) -> AppResult<()> {
    let mut owners: Vec<TitleId> = Vec::new();
    for id in ids {
        let owner = owner_of(*id);
        if !owners.contains(&owner) {
            owners.push(owner);
        }
    }
    for owner in owners {
        let mut ends_title = false;
        for id in ids.iter().filter(|id| owner_of(**id) == owner) {
            if finishes_title(tmdb, pool, *id).await {
                ends_title = true;
                break;
            }
        }
        apply_activity(
            tmdb,
            pool,
            owner,
            Activity::Finished { ends_title },
            true,
            false,
            now,
        )
        .await?;
    }
    Ok(())
}

/// Adds titles played before the tracker existed: a watched movie as Completed, the rest as
/// Watching. Ones TMDB can't return now wait for the next read.
pub async fn adopt_played(tmdb: &Tmdb, pool: &SqlitePool, now: i64) -> AppResult<()> {
    let played = store::untracked_played(pool, ADD_AFTER_MS, ADOPT_PER_READ).await?;
    let adopted = crate::api::http::bounded_join(played, ADOPT_AT_ONCE, |title| async move {
        let owner = match title.kind {
            TitleKind::Movie => TitleId::Movie(title.tmdb),
            TitleKind::Tv => TitleId::Show(title.tmdb),
        };
        let mut entry = untracked_from_tmdb(tmdb, pool, owner).await.ok()?;
        entry.started_at = Some(title.first_played);
        if title.kind == TitleKind::Movie && title.watched {
            entry.status = TrackStatus::Completed;
            entry.finished_at = Some(title.last_played);
        } else {
            entry.status = TrackStatus::Watching;
        }
        Some(entry)
    })
    .await;
    for entry in adopted.into_iter().flatten() {
        store::library_put(pool, &entry, now).await?;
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

    fn matrix() -> LibraryEntry {
        LibraryEntry::untracked(TitleKind::Movie, 603, "The Matrix".into(), Some(1999), None)
    }

    #[tokio::test]
    async fn changes_add_the_title_and_keep_the_rest() {
        let pool = pool().await;
        let rated = track(
            &pool,
            &matrix(),
            TrackChange::Rating { rating: Some(9) },
            10,
        )
        .await
        .unwrap();
        // A rating means it was seen.
        assert_eq!(
            (rated.status, rated.rating, rated.finished_at),
            (TrackStatus::Completed, Some(9), Some(10))
        );
        let noted = track(
            &pool,
            &matrix(),
            TrackChange::Notes {
                notes: Some(" the lobby ".into()),
            },
            20,
        )
        .await
        .unwrap();
        assert_eq!(
            (noted.status, noted.rating, noted.notes.as_deref()),
            (TrackStatus::Completed, Some(9), Some("the lobby"))
        );
        let paused = track(
            &pool,
            &matrix(),
            TrackChange::Status {
                status: TrackStatus::Paused,
            },
            30,
        )
        .await
        .unwrap();
        assert_eq!(
            (paused.status, paused.finished_at),
            (TrackStatus::Paused, Some(10))
        );
        assert!(
            track(
                &pool,
                &matrix(),
                TrackChange::Rating { rating: Some(0) },
                40
            )
            .await
            .is_err()
        );
        let wrong = LibraryEntry {
            id: "title:t603".into(),
            ..matrix()
        };
        assert!(
            track(
                &pool,
                &wrong,
                TrackChange::Remind { remind: Some(true) },
                50
            )
            .await
            .is_err()
        );
    }

    #[tokio::test]
    async fn untracked_titles_start_as_plan_to_watch() {
        let pool = pool().await;
        let reminded = track(
            &pool,
            &matrix(),
            TrackChange::Remind { remind: Some(true) },
            5,
        )
        .await
        .unwrap();
        assert_eq!(
            (reminded.status, reminded.remind, reminded.started_at),
            (TrackStatus::Plan, Some(true), None)
        );
        let watching = track(
            &pool,
            &matrix(),
            TrackChange::Status {
                status: TrackStatus::Watching,
            },
            6,
        )
        .await
        .unwrap();
        assert_eq!(watching.started_at, Some(6));
    }

    #[tokio::test]
    async fn playing_moves_a_tracked_title_forward() {
        let pool = pool().await;
        let tmdb = Tmdb::from_settings();
        store::set_saved(&pool, &matrix(), true, 1).await.unwrap();
        let id = TitleId::Movie(603);
        let saved = store::save_progress(&pool, id, 30_000, 8_000_000, 2)
            .await
            .unwrap();
        // Untracked titles would need TMDB; this one is tracked, so nothing is fetched.
        after_progress(&tmdb, &pool, id, 30_000, saved, 2)
            .await
            .unwrap();
        let entry = store::library_get(&pool, id).await.unwrap().unwrap();
        assert_eq!(
            (entry.status, entry.started_at),
            (TrackStatus::Watching, Some(2))
        );

        let end = store::save_progress(&pool, id, 7_500_000, 8_000_000, 3)
            .await
            .unwrap();
        after_progress(&tmdb, &pool, id, 7_500_000, end, 3)
            .await
            .unwrap();
        let entry = store::library_get(&pool, id).await.unwrap().unwrap();
        assert_eq!(
            (entry.status, entry.finished_at, entry.rewatches),
            (TrackStatus::Completed, Some(3), 0)
        );

        store::save_progress(&pool, id, 10_000, 8_000_000, 4)
            .await
            .unwrap();
        let again = store::save_progress(&pool, id, 7_500_000, 8_000_000, 5)
            .await
            .unwrap();
        after_progress(&tmdb, &pool, id, 7_500_000, again, 5)
            .await
            .unwrap();
        let entry = store::library_get(&pool, id).await.unwrap().unwrap();
        assert_eq!((entry.status, entry.rewatches), (TrackStatus::Completed, 1));
    }

    #[tokio::test]
    async fn a_short_play_of_an_untracked_title_adds_nothing() {
        let pool = pool().await;
        let id = TitleId::Movie(603);
        let saved = store::save_progress(&pool, id, 30_000, 8_000_000, 1)
            .await
            .unwrap();
        after_progress(&Tmdb::from_settings(), &pool, id, 30_000, saved, 1)
            .await
            .unwrap();
        assert!(store::library_get(&pool, id).await.unwrap().is_none());
    }
}

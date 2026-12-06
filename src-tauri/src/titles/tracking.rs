//! Keeps the tracker in step with the viewer: the changes they make by hand, and the status moves
//! that playing and marking cause (Q3). Playing a title that isn't tracked yet adds it as
//! Watching once it has been watched for a while, so Up next and the calendar know it. Finishing
//! or marking a movie or episode writes the diary.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::{ShowDetails, TitleKind};
use super::tmdb::Tmdb;
use super::tracker::{
    Activity, TrackStatus, check_rating, clean_note, ends_show, next_status, owner_of,
    show_has_ended,
};
use crate::db::title_diary::{self as diary, DiarySource, NewDiary};
use crate::db::titles::{self as store, LibraryEntry, SavedProgress};
use crate::errors::{AppError, AppResult};

/// A title played this long without being tracked is added as Watching.
const ADD_AFTER_MS: i64 = 2 * 60_000;
const MAX_REWATCHES: u32 = 999;
/// Played titles adopted into the library per read, so a big history fills in over a few reads.
const ADOPT_PER_READ: i64 = 40;
const ADOPT_AT_ONCE: usize = 4;
/// A second pass over the watched line this soon after a diary line is the same viewing.
const SAME_VIEWING_MS: i64 = 3 * 3_600_000;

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
) -> AppResult<Option<LibraryEntry>> {
    let current = store::library_get(pool, owner).await?;
    let mut next = match &current {
        Some(entry) => entry.clone(),
        None if add => untracked_from_tmdb(tmdb, pool, owner).await?,
        None => return Ok(None),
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
    Ok(Some(next))
}

/// After the player saved a position: Plan to watch becomes Watching, the end of a movie or of an
/// ended show's last episode makes it Completed, and a finished movie seen before counts a rewatch.
/// Crossing the watched line writes a dated diary line, once per viewing.
pub async fn after_progress(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    id: TitleId,
    position_ms: i64,
    saved: SavedProgress,
    now: i64,
) -> AppResult<()> {
    after_playing(tmdb, pool, id, position_ms, saved, now, DiarySource::Play).await
}

/// `after_progress` for a play outside the Movies & TV player: a matched local file writes `file`
/// diary lines.
pub async fn after_playing(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    id: TitleId,
    position_ms: i64,
    saved: SavedProgress,
    now: i64,
    source: DiarySource,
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
    let entry = apply_activity(
        tmdb,
        pool,
        owner_of(id),
        activity,
        add,
        rewatched_movie,
        now,
    )
    .await?;
    let Some(entry) = entry.filter(|_| saved.finished_now) else {
        return Ok(());
    };
    if diary::diary_logged_since(pool, id, now - SAME_VIEWING_MS).await? {
        return Ok(());
    }
    diary::diary_add(
        pool,
        &NewDiary {
            media: id,
            title: entry.title,
            poster: entry.poster,
            episodes: None,
            watched_at: Some(now),
            rewatch: saved.was_watched,
            rating: None,
            note: None,
            source,
        },
        now,
    )
    .await?;
    Ok(())
}

/// After movies or episodes were newly marked watched by hand: the same status moves as finishing
/// them, and a diary line per title. One mark is dated now; many at once ("I've seen this show")
/// are one undated line, as their dates aren't known (Q4).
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
        let marked: Vec<TitleId> = ids
            .iter()
            .copied()
            .filter(|id| owner_of(*id) == owner)
            .collect();
        let mut ends_title = false;
        for id in &marked {
            if finishes_title(tmdb, pool, *id).await {
                ends_title = true;
                break;
            }
        }
        let Some(entry) = apply_activity(
            tmdb,
            pool,
            owner,
            Activity::Finished { ends_title },
            true,
            false,
            now,
        )
        .await?
        else {
            continue;
        };
        let line = match marked.as_slice() {
            [one] => NewDiary {
                media: *one,
                episodes: None,
                watched_at: Some(now),
                source: DiarySource::Manual,
                ..bulk_line(&entry, 0)
            },
            many => bulk_line(&entry, many.len()),
        };
        diary::diary_add(pool, &line, now).await?;
    }
    Ok(())
}

/// One undated line for many episodes of a show marked at once.
fn bulk_line(entry: &LibraryEntry, episodes: usize) -> NewDiary {
    NewDiary {
        media: entry.title_id(),
        title: entry.title.clone(),
        poster: entry.poster.clone(),
        episodes: u32::try_from(episodes).ok(),
        watched_at: None,
        rewatch: false,
        rating: None,
        note: None,
        source: DiarySource::Bulk,
    }
}

/// What a bulk mark did, so it can be undone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkMark {
    /// The episodes it marked that weren't watched before.
    pub ids: Vec<String>,
    pub diary_id: Option<i64>,
    /// The show as it was tracked before, or `None` when it wasn't.
    pub previous: Option<LibraryEntry>,
    pub show: u64,
}

const SEASONS_AT_ONCE: usize = 4;

/// The aired episodes of a show up to `up_to` (included), earlier seasons first; every aired
/// regular episode when `up_to` is `None`. Specials count only when the mark is in specials.
async fn aired_episodes(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: &ShowDetails,
    up_to: Option<(u32, u32)>,
) -> AppResult<Vec<TitleId>> {
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let last_aired = show.last_episode.as_ref().map(|e| (e.season, e.episode));
    let numbers: Vec<u32> = match up_to {
        Some((0, _)) => vec![0],
        _ => show
            .seasons
            .iter()
            .filter(|s| s.number > 0 && s.episode_count > 0)
            .filter(|s| up_to.is_none_or(|(season, _)| s.number <= season))
            .map(|s| s.number)
            .collect(),
    };
    let seasons = crate::api::http::bounded_join(numbers, SEASONS_AT_ONCE, |number| async move {
        tmdb.season(pool, show.summary.tmdb, number).await
    })
    .await;
    let mut ids = Vec::new();
    for season in seasons {
        let season = season?;
        for episode in &season.episodes {
            let at = (season.number, episode.number);
            let aired = episode
                .air_date
                .as_deref()
                .is_none_or(|d| d <= today.as_str())
                && (season.number == 0 || last_aired.is_none_or(|last| at <= last));
            if aired && up_to.is_none_or(|limit| at <= limit) {
                ids.push(TitleId::Episode {
                    show: show.summary.tmdb,
                    season: at.0,
                    episode: at.1,
                });
            }
        }
    }
    ids.sort_by_key(|id| match id {
        TitleId::Episode {
            season, episode, ..
        } => (*season, *episode),
        _ => (0, 0),
    });
    Ok(ids)
}

/// Marks every aired episode up to `up_to`, or all of them ("I've seen this show"), in one
/// transaction, with one undated diary line (Q4). The whole show of an ended series is Completed;
/// a still airing one stays Watching, caught up.
pub async fn mark_show(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: u64,
    up_to: Option<(u32, u32)>,
    now: i64,
) -> AppResult<BulkMark> {
    let details = tmdb.show(pool, show).await?;
    let episodes = aired_episodes(tmdb, pool, &details, up_to).await?;
    let previous = store::library_get(pool, TitleId::Show(show)).await?;
    let marked = store::set_watched(pool, &episodes, true, now).await?;
    let last = details.last_episode.as_ref().map(|e| (e.season, e.episode));
    let ends_title = match up_to {
        None => show_has_ended(&details.status),
        Some((season, episode)) => ends_show(&details.status, last, season, episode),
    };
    let entry = apply_activity(
        tmdb,
        pool,
        TitleId::Show(show),
        Activity::Finished { ends_title },
        true,
        false,
        now,
    )
    .await?;
    let diary_id = match entry {
        Some(entry) if !marked.is_empty() => {
            Some(diary::diary_add(pool, &bulk_line(&entry, marked.len()), now).await?)
        }
        _ => None,
    };
    Ok(BulkMark {
        ids: marked.iter().map(ToString::to_string).collect(),
        diary_id,
        previous,
        show,
    })
}

/// Takes a bulk mark back: its episodes, its diary line and the show's status.
pub async fn undo_mark(pool: &SqlitePool, mark: &BulkMark, now: i64) -> AppResult<()> {
    let ids = mark
        .ids
        .iter()
        .map(|id| match TitleId::parse(id) {
            Some(episode @ TitleId::Episode { show, .. }) if show == mark.show => Ok(episode),
            _ => Err(AppError::Validation("Invalid episode ID".into())),
        })
        .collect::<AppResult<Vec<_>>>()?;
    store::clear_watched(pool, &ids).await?;
    if let Some(id) = mark.diary_id {
        diary::diary_remove(pool, id).await?;
    }
    match &mark.previous {
        Some(previous) if previous.title_id() == TitleId::Show(mark.show) => {
            store::library_put(pool, previous, now).await
        }
        Some(_) => Err(AppError::Validation("Invalid title ID".into())),
        None => store::library_remove(pool, TitleId::Show(mark.show)).await,
    }
}

/// A line the viewer writes in the diary. A rewatch of a whole movie or show also counts on the
/// tracked title.
pub async fn log_watch(pool: &SqlitePool, line: &NewDiary, now: i64) -> AppResult<i64> {
    let mut tx = pool.begin().await?;
    if line.rewatch
        && !matches!(line.media, TitleId::Episode { .. })
        && let Some(mut entry) = store::library_get(&mut *tx, line.media).await?
    {
        entry.rewatches = (entry.rewatches + 1).min(MAX_REWATCHES);
        store::library_put(&mut *tx, &entry, now).await?;
    }
    let id = diary::diary_add(&mut *tx, line, now).await?;
    tx.commit().await?;
    Ok(id)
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

    #[tokio::test]
    async fn finishing_writes_one_diary_line_per_viewing() {
        let pool = pool().await;
        let tmdb = Tmdb::from_settings();
        store::set_saved(&pool, &matrix(), true, 1).await.unwrap();
        let id = TitleId::Movie(603);
        for (position, at) in [(7_500_000, 10), (100_000, 20), (7_600_000, 30)] {
            let saved = store::save_progress(&pool, id, position, 8_000_000, at)
                .await
                .unwrap();
            after_progress(&tmdb, &pool, id, position, saved, at)
                .await
                .unwrap();
        }
        // The second pass over the line came within the same viewing.
        let lines = diary::diary_all(&pool).await.unwrap();
        assert_eq!(lines.len(), 1);
        assert_eq!(
            (
                lines[0].watched_at,
                lines[0].rewatch,
                lines[0].title.as_str()
            ),
            (Some(10), false, "The Matrix")
        );

        let later = SAME_VIEWING_MS + 100;
        store::save_progress(&pool, id, 100_000, 8_000_000, later)
            .await
            .unwrap();
        let again = store::save_progress(&pool, id, 7_600_000, 8_000_000, later + 1)
            .await
            .unwrap();
        after_progress(&tmdb, &pool, id, 7_600_000, again, later + 1)
            .await
            .unwrap();
        let lines = diary::diary_all(&pool).await.unwrap();
        assert_eq!(lines.len(), 2);
        assert!(lines[1].rewatch);
    }

    #[tokio::test]
    async fn marks_write_a_dated_line_or_one_undated_bulk_line() {
        let pool = pool().await;
        let tmdb = Tmdb::from_settings();
        store::set_saved(&pool, &matrix(), true, 1).await.unwrap();
        let show = LibraryEntry::untracked(TitleKind::Tv, 1396, "Breaking Bad".into(), None, None);
        store::set_saved(&pool, &show, true, 1).await.unwrap();
        after_marks(&tmdb, &pool, &[TitleId::Movie(603)], 5)
            .await
            .unwrap();
        let episodes: Vec<TitleId> = (1..=7)
            .map(|episode| TitleId::Episode {
                show: 1396,
                season: 1,
                episode,
            })
            .collect();
        after_marks(&tmdb, &pool, &episodes, 6).await.unwrap();
        let lines = diary::diary_all(&pool).await.unwrap();
        assert_eq!(
            lines
                .iter()
                .map(|l| (l.media_id.as_str(), l.watched_at, l.episodes, l.source))
                .collect::<Vec<_>>(),
            [
                ("title:m603", Some(5), None, DiarySource::Manual),
                ("title:t1396", None, Some(7), DiarySource::Bulk),
            ]
        );
        let movie = store::library_get(&pool, TitleId::Movie(603))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(movie.status, TrackStatus::Completed);
    }

    #[tokio::test]
    async fn a_logged_rewatch_counts_on_the_title() {
        let pool = pool().await;
        store::set_saved(&pool, &matrix(), true, 1).await.unwrap();
        let line = NewDiary {
            media: TitleId::Movie(603),
            title: "The Matrix".into(),
            poster: None,
            episodes: None,
            watched_at: Some(3),
            rewatch: true,
            rating: Some(10),
            note: None,
            source: DiarySource::Manual,
        };
        log_watch(&pool, &line, 4).await.unwrap();
        let entry = store::library_get(&pool, TitleId::Movie(603))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(entry.rewatches, 1);
        assert_eq!(diary::diary_all(&pool).await.unwrap()[0].rating, Some(10));
    }

    async fn show_server(status: &str) -> wiremock::MockServer {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, ResponseTemplate};
        let server = wiremock::MockServer::start().await;
        let show = serde_json::json!({
            "id": 1396, "name": "Breaking Bad", "status": status,
            "seasons": [
                {"season_number": 0, "episode_count": 1},
                {"season_number": 1, "episode_count": 3},
                {"season_number": 2, "episode_count": 3}
            ],
            "last_episode_to_air": {"season_number": 2, "episode_number": 2, "air_date": "2020-01-02"},
            "next_episode_to_air": {"season_number": 2, "episode_number": 3, "air_date": "2999-01-01"}
        });
        Mock::given(method("GET"))
            .and(path("/tv/1396"))
            .respond_with(ResponseTemplate::new(200).set_body_json(show))
            .mount(&server)
            .await;
        for season in [1, 2] {
            let episodes: Vec<_> = (1..=3)
                .map(|n| {
                    let air = if season == 2 && n == 3 {
                        "2999-01-01"
                    } else {
                        "2019-01-01"
                    };
                    serde_json::json!({"episode_number": n, "air_date": air})
                })
                .collect();
            Mock::given(method("GET"))
                .and(path(format!("/tv/1396/season/{season}")))
                .respond_with(ResponseTemplate::new(200).set_body_json(
                    serde_json::json!({"season_number": season, "episodes": episodes}),
                ))
                .mount(&server)
                .await;
        }
        server
    }

    fn episode(season: u32, episode: u32) -> String {
        TitleId::Episode {
            show: 1396,
            season,
            episode,
        }
        .to_string()
    }

    #[tokio::test]
    async fn the_whole_show_is_marked_once_and_undone() {
        let server = show_server("Returning Series").await;
        let tmdb = Tmdb::for_tests(server.uri(), Some("tok"));
        let pool = pool().await;
        let mark = mark_show(&tmdb, &pool, 1396, None, 10).await.unwrap();
        // Only aired episodes; specials stay out.
        assert_eq!(
            mark.ids,
            [
                episode(1, 1),
                episode(1, 2),
                episode(1, 3),
                episode(2, 1),
                episode(2, 2)
            ]
        );
        let entry = store::library_get(&pool, TitleId::Show(1396))
            .await
            .unwrap()
            .unwrap();
        // Still airing: Watching, caught up.
        assert_eq!(entry.status, TrackStatus::Watching);
        let lines = diary::diary_all(&pool).await.unwrap();
        assert_eq!(
            (lines.len(), lines[0].episodes, lines[0].watched_at),
            (1, Some(5), None)
        );

        undo_mark(&pool, &mark, 20).await.unwrap();
        assert!(
            store::progress_for(&pool, TitleKind::Tv, 1396)
                .await
                .unwrap()
                .is_empty()
        );
        assert!(diary::diary_all(&pool).await.unwrap().is_empty());
        assert!(
            store::library_get(&pool, TitleId::Show(1396))
                .await
                .unwrap()
                .is_none()
        );
    }

    #[tokio::test]
    async fn up_to_here_includes_earlier_seasons_and_an_ended_shows_end_completes_it() {
        let server = show_server("Ended").await;
        let tmdb = Tmdb::for_tests(server.uri(), Some("tok"));
        let pool = pool().await;
        store::set_watched(&pool, &[TitleId::parse(&episode(1, 1)).unwrap()], true, 1)
            .await
            .unwrap();
        let mark = mark_show(&tmdb, &pool, 1396, Some((2, 1)), 10)
            .await
            .unwrap();
        assert_eq!(mark.ids, [episode(1, 2), episode(1, 3), episode(2, 1)]);
        let entry = store::library_get(&pool, TitleId::Show(1396))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(entry.status, TrackStatus::Watching);

        let rest = mark_show(&tmdb, &pool, 1396, Some((2, 2)), 11)
            .await
            .unwrap();
        assert_eq!(rest.ids, [episode(2, 2)]);
        let entry = store::library_get(&pool, TitleId::Show(1396))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(entry.status, TrackStatus::Completed);
        // Undo puts back the status it had.
        undo_mark(&pool, &rest, 12).await.unwrap();
        let entry = store::library_get(&pool, TitleId::Show(1396))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(entry.status, TrackStatus::Watching);
        let forged = BulkMark {
            ids: vec!["title:e1399:1:1".into()],
            diary_id: None,
            previous: None,
            show: 1396,
        };
        assert!(undo_mark(&pool, &forged, 13).await.is_err());
    }
}

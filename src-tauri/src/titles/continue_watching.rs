//! The Movies & TV continue watching shelf: the movie or episode each title was left on, with its
//! position, and the next aired episode once the last one was finished.

use std::collections::HashSet;

use futures_util::StreamExt as _;
use serde::Serialize;
use sqlx::SqlitePool;

use super::filler::EpisodeFlag;
use super::id::TitleId;
use super::model::{Season, SeasonSummary, ShowDetails, TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use super::tracker::TrackStatus;
use crate::db::titles::{self as store, ContinueRow, Progress};
use crate::errors::AppResult;

/// Titles read from the database; some fall away (finished movies, shows with nothing new).
const ROWS_READ: i64 = 40;
const ITEMS_SHOWN: usize = 20;
const AT_ONCE: usize = 6;
/// Past this share of the runtime a movie or episode counts as finished, as the player's resume.
const FINISHED_SHARE: f64 = 0.95;
/// Watching shows Up next reads at most.
const UP_NEXT_SHOWS: usize = 100;

/// How far into a season the viewer is, of its aired episodes.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SeasonProgress {
    pub watched: u32,
    pub aired: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContinueItem {
    /// The movie or episode to play.
    pub media_id: String,
    /// The movie, or the episode's show.
    pub title: TitleSummary,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub episode_name: Option<String>,
    /// The episode's still, or the movie's backdrop.
    pub still: Option<String>,
    pub runtime_min: Option<u32>,
    /// 0 for an episode not started yet (`up_next`).
    pub position_ms: i64,
    pub duration_ms: i64,
    /// The episode after the one last finished.
    pub up_next: bool,
    /// An up next episode that aired after the viewer last watched the show.
    pub new: bool,
    /// The episode's season, for a show.
    pub season_progress: Option<SeasonProgress>,
    pub updated_at: i64,
}

fn finished(row: &ContinueRow) -> bool {
    #[allow(clippy::cast_precision_loss)]
    let near_end =
        row.duration_ms > 0 && row.position_ms as f64 >= row.duration_ms as f64 * FINISHED_SHARE;
    row.watched || near_end
}

fn aired(air_date: Option<&str>, today: &str) -> bool {
    air_date.is_none_or(|d| d <= today)
}

/// Whether `air_date` is a later day than `since_ms` (UTC, as TMDB's dates).
fn aired_since(air_date: Option<&str>, since_ms: i64) -> bool {
    let Some(since) = chrono::DateTime::from_timestamp_millis(since_ms) else {
        return false;
    };
    air_date.is_some_and(|d| d > since.format("%Y-%m-%d").to_string().as_str())
}

/// The season's aired episodes, and how many of them are watched; none for specials.
fn season_progress(season: &Season, rows: &[Progress], today: &str) -> Option<SeasonProgress> {
    if season.number == 0 {
        return None;
    }
    let aired: Vec<u32> = season
        .episodes
        .iter()
        .filter(|e| aired(e.air_date.as_deref(), today))
        .map(|e| e.number)
        .collect();
    let watched = aired
        .iter()
        .filter(|&&n| {
            rows.iter()
                .any(|p| p.watched && p.season == Some(season.number) && p.episode == Some(n))
        })
        .count();
    let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
    (!aired.is_empty()).then(|| SeasonProgress {
        watched: count(watched),
        aired: count(aired.len()),
    })
}

/// The regular season after `season` that has episodes.
fn season_after(seasons: &[SeasonSummary], season: u32) -> Option<u32> {
    seasons
        .iter()
        .filter(|s| s.number > season && s.number > 0 && s.episode_count > 0)
        .map(|s| s.number)
        .min()
}

/// The season's filler episodes, by id, when the viewer hides filler.
async fn filler_in(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: u64,
    season: u32,
    skip_filler: bool,
) -> HashSet<String> {
    if !skip_filler {
        return HashSet::new();
    }
    super::filler::season_flags(tmdb, pool, show, season)
        .await
        .map(|flags| {
            flags
                .into_iter()
                .filter(|(_, flag)| *flag == EpisodeFlag::Filler)
                .map(|(id, _)| id)
                .collect()
        })
        .unwrap_or_default()
}

/// The aired episode after `episode`: later in `current`, else the first of the next season.
/// With `skip_filler`, anime filler episodes are passed over.
async fn next_episode(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: &ShowDetails,
    current: &Season,
    episode: u32,
    today: &str,
    skip_filler: bool,
) -> Option<(Season, u32)> {
    let id = show.summary.tmdb;
    let mut season = current.clone();
    let mut after = Some(episode);
    let mut filler = filler_in(tmdb, pool, id, season.number, skip_filler).await;
    loop {
        let next = match after {
            Some(number) => season.episodes.iter().find(|e| e.number > number),
            None => season.episodes.first(),
        };
        if let Some(next) = next {
            if !aired(next.air_date.as_deref(), today) {
                return None;
            }
            if filler.contains(&next.id) {
                after = Some(next.number);
                continue;
            }
            let number = next.number;
            return Some((season, number));
        }
        if season.number == 0 {
            return None;
        }
        season = tmdb
            .season(pool, id, season_after(&show.seasons, season.number)?)
            .await
            .ok()?;
        filler = filler_in(tmdb, pool, id, season.number, skip_filler).await;
        after = None;
    }
}

async fn movie_item(tmdb: &Tmdb, pool: &SqlitePool, row: &ContinueRow) -> Option<ContinueItem> {
    if finished(row) || row.position_ms <= 0 {
        return None;
    }
    let movie = tmdb.movie(pool, row.tmdb).await.ok()?;
    Some(ContinueItem {
        media_id: TitleId::Movie(row.tmdb).to_string(),
        still: movie.summary.backdrop.clone(),
        runtime_min: movie.runtime_min,
        title: movie.summary,
        season: None,
        episode: None,
        episode_name: None,
        position_ms: row.position_ms,
        duration_ms: row.duration_ms,
        up_next: false,
        new: false,
        season_progress: None,
        updated_at: row.updated_at,
    })
}

/// The show's episode `row` points at, or the next one when it was finished; `rows` are all of the
/// show's progress rows.
async fn show_item(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    row: &ContinueRow,
    rows: &[Progress],
    today: &str,
    skip_filler: bool,
) -> Option<ContinueItem> {
    let (season_number, episode_number) = (row.season?, row.episode?);
    let show = tmdb.show(pool, row.tmdb).await.ok()?;
    let season = tmdb.season(pool, row.tmdb, season_number).await.ok()?;
    let up_next = finished(row);
    let (season, number) = if up_next {
        let (season, number) = next_episode(
            tmdb,
            pool,
            &show,
            &season,
            episode_number,
            today,
            skip_filler,
        )
        .await?;
        // A next episode already marked watched means the viewer is past it some other way.
        let done = rows
            .iter()
            .any(|p| p.watched && p.season == Some(season.number) && p.episode == Some(number));
        if done {
            return None;
        }
        (season, number)
    } else if row.position_ms > 0 {
        (season, episode_number)
    } else {
        return None;
    };
    let episode = season.episodes.iter().find(|e| e.number == number);
    Some(ContinueItem {
        media_id: TitleId::Episode {
            show: row.tmdb,
            season: season.number,
            episode: number,
        }
        .to_string(),
        episode_name: episode.map(|e| e.name.clone()).filter(|n| !n.is_empty()),
        still: episode
            .and_then(|e| e.still.clone())
            .or_else(|| show.summary.backdrop.clone()),
        runtime_min: episode.and_then(|e| e.runtime_min),
        title: show.summary,
        season: Some(season.number),
        episode: Some(number),
        position_ms: if up_next { 0 } else { row.position_ms },
        duration_ms: if up_next { 0 } else { row.duration_ms },
        up_next,
        new: up_next
            && !rows.is_empty()
            && aired_since(episode.and_then(|e| e.air_date.as_deref()), row.updated_at),
        season_progress: season_progress(&season, rows, today),
        updated_at: row.updated_at,
    })
}

async fn show_item_from_row(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    row: &ContinueRow,
    today: &str,
    skip_filler: bool,
) -> Option<ContinueItem> {
    let rows = store::progress_for(pool, TitleKind::Tv, row.tmdb)
        .await
        .ok()?;
    show_item(tmdb, pool, row, &rows, today, skip_filler).await
}

/// The newest of a show's rows; rows marked together share a time, so the highest episode wins.
fn latest_row(show: u64, rows: &[Progress]) -> Option<ContinueRow> {
    let latest = rows
        .iter()
        .filter(|p| p.season.is_some() && p.episode.is_some())
        .max_by_key(|p| (p.updated_at, p.season, p.episode))?;
    Some(ContinueRow {
        kind: TitleKind::Tv,
        tmdb: show,
        season: latest.season,
        episode: latest.episode,
        position_ms: latest.position_ms,
        duration_ms: latest.duration_ms,
        watched: latest.watched,
        updated_at: latest.updated_at,
    })
}

/// A show nothing was played of yet starts at its first episode: "episode 0" finished.
fn start_row(show: u64, updated_at: i64) -> ContinueRow {
    ContinueRow {
        kind: TitleKind::Tv,
        tmdb: show,
        season: Some(1),
        episode: Some(0),
        position_ms: 0,
        duration_ms: 0,
        watched: true,
        updated_at,
    }
}

/// The episode to watch next of every show the viewer is Watching, last watched first; shows
/// caught up with nothing aired after are left out.
pub async fn up_next(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    skip_filler: bool,
) -> AppResult<Vec<ContinueItem>> {
    let shows: Vec<_> = store::library(pool)
        .await?
        .into_iter()
        .filter(|e| e.kind == TitleKind::Tv && e.status == TrackStatus::Watching)
        .take(UP_NEXT_SHOWS)
        .collect();
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let today = today.as_str();
    let mut items: Vec<ContinueItem> = futures_util::stream::iter(shows)
        .map(|entry| async move {
            let rows = store::progress_for(pool, TitleKind::Tv, entry.tmdb)
                .await
                .ok()?;
            let row = latest_row(entry.tmdb, &rows)
                .unwrap_or_else(|| start_row(entry.tmdb, entry.updated_at));
            show_item(tmdb, pool, &row, &rows, today, skip_filler).await
        })
        .buffer_unordered(AT_ONCE)
        .filter_map(|item| async move { item })
        .collect()
        .await;
    items.sort_by_key(|item| std::cmp::Reverse(item.updated_at));
    Ok(items)
}

/// The shelf, newest first.
pub async fn items(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    skip_filler: bool,
) -> AppResult<Vec<ContinueItem>> {
    let rows = store::continue_rows(pool, ROWS_READ).await?;
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let today = today.as_str();
    Ok(futures_util::stream::iter(rows)
        .map(|row| async move {
            match row.kind {
                TitleKind::Movie => movie_item(tmdb, pool, &row).await,
                TitleKind::Tv => show_item_from_row(tmdb, pool, &row, today, skip_filler).await,
            }
        })
        .buffered(AT_ONCE)
        .filter_map(|item| async move { item })
        .take(ITEMS_SHOWN)
        .collect()
        .await)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(position_ms: i64, duration_ms: i64, watched: bool) -> ContinueRow {
        ContinueRow {
            kind: TitleKind::Tv,
            tmdb: 1,
            season: Some(1),
            episode: Some(1),
            position_ms,
            duration_ms,
            watched,
            updated_at: 0,
        }
    }

    #[test]
    fn finished_means_watched_or_at_the_credits() {
        assert!(!finished(&row(600_000, 3_000_000, false)));
        assert!(finished(&row(2_900_000, 3_000_000, false)));
        assert!(finished(&row(0, 0, true)));
    }

    #[test]
    fn the_next_season_skips_specials_and_empty_ones() {
        let season = |number, episode_count| SeasonSummary {
            number,
            name: String::new(),
            episode_count,
            air_date: None,
            poster: None,
        };
        let seasons = [season(0, 5), season(1, 10), season(2, 0), season(3, 8)];
        assert_eq!(season_after(&seasons, 1), Some(3));
        assert_eq!(season_after(&seasons, 3), None);
        assert!(aired(Some("2026-11-01"), "2026-11-30"));
        assert!(!aired(Some("2027-01-14"), "2026-11-30"));
        assert!(aired(None, "2026-11-30"));
    }

    fn progress(season: u32, episode: u32, watched: bool, updated_at: i64) -> Progress {
        Progress {
            media_id: format!("title:e1:{season}:{episode}"),
            season: Some(season),
            episode: Some(episode),
            position_ms: 0,
            duration_ms: 0,
            watched,
            updated_at,
            rating: None,
        }
    }

    #[test]
    fn season_progress_counts_aired_episodes_only() {
        let episode = |number, air: &str| crate::titles::model::Episode {
            id: String::new(),
            number,
            name: String::new(),
            overview: String::new(),
            still: None,
            air_date: Some(air.into()),
            runtime_min: None,
        };
        let season = Season {
            show: 1,
            number: 2,
            name: String::new(),
            overview: String::new(),
            poster: None,
            episodes: vec![
                episode(1, "2026-01-01"),
                episode(2, "2026-01-08"),
                episode(3, "2099-01-01"),
            ],
        };
        let rows = [
            progress(2, 1, true, 5),
            progress(1, 2, true, 6),
            progress(2, 2, false, 7),
        ];
        assert_eq!(
            season_progress(&season, &rows, "2026-12-02"),
            Some(SeasonProgress {
                watched: 1,
                aired: 2
            })
        );
    }

    #[test]
    fn the_latest_row_wins_and_new_means_aired_after_it() {
        let rows = [
            progress(1, 3, true, 9),
            progress(1, 4, true, 9),
            progress(1, 2, true, 3),
        ];
        let row = latest_row(1, &rows).unwrap();
        assert_eq!((row.season, row.episode), (Some(1), Some(4)));
        // 2026-12-02 00:00 UTC.
        let watched = 1_796_169_600_000;
        assert!(aired_since(Some("2026-12-03"), watched));
        assert!(!aired_since(Some("2026-12-02"), watched));
        assert!(!aired_since(None, watched));
        assert_eq!(start_row(1, 0).episode, Some(0));
    }
}

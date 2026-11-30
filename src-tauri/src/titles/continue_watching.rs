//! The Movies & TV continue watching shelf: the movie or episode each title was left on, with its
//! position, and the next aired episode once the last one was finished.

use futures_util::StreamExt as _;
use serde::Serialize;
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::{Season, SeasonSummary, TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use crate::db::titles::{self as store, ContinueRow};
use crate::errors::AppResult;

/// Titles read from the database; some fall away (finished movies, shows with nothing new).
const ROWS_READ: i64 = 40;
const ITEMS_SHOWN: usize = 20;
const AT_ONCE: usize = 6;
/// Past this share of the runtime a movie or episode counts as finished, as the player's resume.
const FINISHED_SHARE: f64 = 0.95;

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

/// The regular season after `season` that has episodes.
fn season_after(seasons: &[SeasonSummary], season: u32) -> Option<u32> {
    seasons
        .iter()
        .filter(|s| s.number > season && s.number > 0 && s.episode_count > 0)
        .map(|s| s.number)
        .min()
}

/// The aired episode after `episode`: later in `current`, else the first of the next season.
async fn next_episode(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: u64,
    seasons: &[SeasonSummary],
    current: &Season,
    episode: u32,
    today: &str,
) -> Option<(Season, u32)> {
    if let Some(next) = current.episodes.iter().find(|e| e.number > episode) {
        return aired(next.air_date.as_deref(), today).then(|| (current.clone(), next.number));
    }
    if current.number == 0 {
        return None;
    }
    let season = tmdb
        .season(pool, show, season_after(seasons, current.number)?)
        .await
        .ok()?;
    let first = season.episodes.first()?;
    let number = first.number;
    aired(first.air_date.as_deref(), today).then_some((season, number))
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
        updated_at: row.updated_at,
    })
}

async fn show_item(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    row: &ContinueRow,
    today: &str,
) -> Option<ContinueItem> {
    let (season_number, episode_number) = (row.season?, row.episode?);
    let show = tmdb.show(pool, row.tmdb).await.ok()?;
    let season = tmdb.season(pool, row.tmdb, season_number).await.ok()?;
    let up_next = finished(row);
    let (season, number) = if up_next {
        let (season, number) = next_episode(
            tmdb,
            pool,
            row.tmdb,
            &show.seasons,
            &season,
            episode_number,
            today,
        )
        .await?;
        // A next episode already marked watched means the viewer is past it some other way.
        let done = store::progress_for(pool, TitleKind::Tv, row.tmdb)
            .await
            .ok()?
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
        updated_at: row.updated_at,
    })
}

/// The shelf, newest first.
pub async fn items(tmdb: &Tmdb, pool: &SqlitePool) -> AppResult<Vec<ContinueItem>> {
    let rows = store::continue_rows(pool, ROWS_READ).await?;
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let today = today.as_str();
    Ok(futures_util::stream::iter(rows)
        .map(|row| async move {
            match row.kind {
                TitleKind::Movie => movie_item(tmdb, pool, &row).await,
                TitleKind::Tv => show_item(tmdb, pool, &row, today).await,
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
}

//! Every aired episode's TMDB rating across a show's seasons, for the ratings grid on its page.
//! Seasons come 20 to a request, TMDB's limit for `append_to_response`.

use serde::Serialize;
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::raw::SeasonDetails;
use super::tmdb::Tmdb;
use crate::errors::{AppError, AppResult};

const PER_REQUEST: usize = 20;
/// Long-running anime have a few hundred seasons at most; anything past this is not a real show.
const MAX_SEASONS: usize = 400;
/// Below this, a rating is one or two people's opinion: the grid hatches it.
pub const FEW_VOTES: u32 = 10;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeRating {
    pub id: String,
    pub number: u32,
    pub name: String,
    pub air_date: Option<String>,
    /// TMDB's average out of 10, or `None` when nobody has rated it.
    pub rating: Option<f32>,
    pub votes: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SeasonRatings {
    pub number: u32,
    /// The season's average, weighted by votes, so one stray vote doesn't drag it.
    pub average: Option<f32>,
    pub episodes: Vec<EpisodeRating>,
}

/// The aired, numbered episodes of one season. Specials (season 0) never reach here.
#[allow(clippy::cast_possible_truncation)]
fn season_ratings(show: u64, season: SeasonDetails, today: &str) -> SeasonRatings {
    let number = season.season_number;
    let episodes: Vec<EpisodeRating> = season
        .episodes
        .into_iter()
        .filter(|e| e.episode_number > 0)
        .filter(|e| {
            e.air_date
                .as_deref()
                .is_some_and(|d| !d.is_empty() && d <= today)
        })
        .map(|e| EpisodeRating {
            id: TitleId::Episode {
                show,
                season: number,
                episode: e.episode_number,
            }
            .to_string(),
            number: e.episode_number,
            name: e.name,
            air_date: e.air_date,
            rating: (e.vote_count > 0 && e.vote_average > 0.0).then_some(e.vote_average),
            votes: e.vote_count,
        })
        .collect();
    let (sum, votes) = episodes
        .iter()
        .filter_map(|e| {
            e.rating
                .map(|r| (f64::from(r) * f64::from(e.votes), e.votes))
        })
        .fold((0.0_f64, 0_u32), |(s, v), (r, n)| {
            (s + r, v.saturating_add(n))
        });
    SeasonRatings {
        number,
        average: (votes > 0).then(|| (sum / f64::from(votes)) as f32),
        episodes,
    }
}

/// Reads the `season/<n>` parts of an appended reply, skipping any TMDB left out.
fn read_reply(show: u64, body: &str, asked: &[u32], today: &str) -> AppResult<Vec<SeasonRatings>> {
    let mut reply: serde_json::Map<String, serde_json::Value> = serde_json::from_str(body)?;
    let mut seasons = Vec::new();
    for n in asked {
        let Some(part) = reply.remove(&format!("season/{n}")) else {
            continue;
        };
        if let Ok(season) = serde_json::from_value::<SeasonDetails>(part) {
            seasons.push(season_ratings(show, season, today));
        }
    }
    Ok(seasons)
}

/// The ratings of `seasons` (regular seasons only; 0 is dropped), in season order. Seasons with no
/// aired episodes are left out.
pub async fn ratings(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: u64,
    seasons: &[u32],
) -> AppResult<Vec<SeasonRatings>> {
    let mut wanted: Vec<u32> = seasons.iter().copied().filter(|n| *n > 0).collect();
    wanted.sort_unstable();
    wanted.dedup();
    if wanted.len() > MAX_SEASONS {
        return Err(AppError::Validation("Too many seasons".into()));
    }
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let mut out = Vec::new();
    for chunk in wanted.chunks(PER_REQUEST) {
        let body = tmdb.seasons_appended(pool, show, chunk).await?;
        out.extend(read_reply(show, &body, chunk, &today)?);
    }
    out.retain(|season| !season.episodes.is_empty());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply() -> String {
        serde_json::json!({
            "id": 1396,
            "season/1": {"season_number": 1, "episodes": [
                {"episode_number": 1, "name": "Pilot", "air_date": "2008-01-20", "vote_average": 8.0, "vote_count": 30},
                {"episode_number": 2, "name": "Cat's in the Bag", "air_date": "2008-01-27", "vote_average": 9.0, "vote_count": 10},
                {"episode_number": 3, "name": "Unrated", "air_date": "2008-02-10", "vote_average": 0.0, "vote_count": 0},
                {"episode_number": 4, "name": "Not aired", "air_date": "2099-01-01", "vote_average": 0.0, "vote_count": 0},
                {"episode_number": 5, "name": "No date", "air_date": null}
            ]},
            "season/2": {"season_number": 2, "episodes": [
                {"episode_number": 1, "name": "Later", "air_date": "2099-03-01"}
            ]}
        })
        .to_string()
    }

    #[test]
    fn aired_episodes_with_a_vote_weighted_average() {
        let seasons = read_reply(1396, &reply(), &[1, 2, 3], "2026-12-03").unwrap();
        assert_eq!(seasons.len(), 2, "season 3 isn't in the reply");
        let first = &seasons[0];
        assert_eq!(
            first.episodes.iter().map(|e| e.number).collect::<Vec<_>>(),
            [1, 2, 3]
        );
        assert_eq!(first.episodes[0].id, "title:e1396:1:1");
        assert_eq!(first.episodes[2].rating, None);
        // (8 × 30 + 9 × 10) / 40
        assert!((first.average.unwrap() - 8.25).abs() < 1e-4);
        assert!(seasons[1].episodes.is_empty());
        assert_eq!(seasons[1].average, None);
    }

    #[test]
    fn a_broken_season_is_skipped_not_fatal() {
        let body = serde_json::json!({"season/1": {"episodes": "nope"}}).to_string();
        assert!(read_reply(1, &body, &[1], "2026-12-03").unwrap().is_empty());
        assert!(read_reply(1, "not json", &[1], "2026-12-03").is_err());
    }
}

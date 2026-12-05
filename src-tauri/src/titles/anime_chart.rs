//! The seasonal anime chart (2.4): a season's anime from `AniList`, most popular first, each with
//! its next episode and main studio, matched to TMDB so it opens the same pages as everything else.
//! One `AniList` request a season (two pages as aliases), cached for six hours; the page gets the
//! chart in batches as titles are matched. Unmatched entries (often not on TMDB yet) are left out.

use std::collections::HashSet;

use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::anilist::{ENDPOINT, Media, graphql, next_season, reference, season_of};
use super::catalog::match_title;
use super::model::TitleSummary;
use super::tmdb::Tmdb;
use crate::errors::{AppError, AppResult};

const FRESH_SECS: i64 = 6 * 3_600;
const MATCHES_AT_ONCE: usize = 6;
/// Entries sent to the page at a time while matching.
const BATCH: usize = 12;
pub const SEASONS: [&str; 4] = ["WINTER", "SPRING", "SUMMER", "FALL"];

const QUERY: &str = r"query ($season: MediaSeason, $year: Int) {
  p1: Page(page: 1, perPage: 50) { media(type: ANIME, season: $season, seasonYear: $year, sort: POPULARITY_DESC, isAdult: false) { ...chart } }
  p2: Page(page: 2, perPage: 50) { media(type: ANIME, season: $season, seasonYear: $year, sort: POPULARITY_DESC, isAdult: false) { ...chart } }
}
fragment chart on Media {
  id format seasonYear startDate { year } title { romaji english native } synonyms
  episodes nextAiringEpisode { episode airingAt } studios(isMain: true) { nodes { name } }
}";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NextAiring {
    episode: u32,
    airing_at: i64,
}

#[derive(Deserialize)]
struct Studio {
    name: String,
}

#[derive(Deserialize, Default)]
struct Studios {
    #[serde(default)]
    nodes: Vec<Studio>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChartMedia {
    #[serde(flatten)]
    entry: Media,
    episodes: Option<u32>,
    next_airing_episode: Option<NextAiring>,
    #[serde(default)]
    studios: Studios,
}

#[derive(Deserialize)]
struct Page {
    #[serde(default)]
    media: Vec<ChartMedia>,
}

#[derive(Deserialize)]
struct Pages {
    p1: Option<Page>,
    p2: Option<Page>,
}

#[derive(Deserialize)]
struct Reply {
    data: Option<Pages>,
}

/// One anime of the season.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChartEntry {
    pub title: TitleSummary,
    /// `AniList`'s format: TV, `TV_SHORT`, MOVIE, OVA, ONA, SPECIAL.
    pub format: Option<String>,
    pub episodes: Option<u32>,
    pub next_episode: Option<u32>,
    /// When the next episode airs, in ms.
    pub next_at: Option<i64>,
    pub studio: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SeasonChart {
    pub season: &'static str,
    pub year: u16,
    pub entries: Vec<ChartEntry>,
    pub done: bool,
}

/// The season asked for, checked; this season when none is.
pub fn pick(season: Option<&str>, year: Option<u16>) -> AppResult<(&'static str, u16)> {
    if let (Some(season), Some(year)) = (season, year) {
        return SEASONS
            .into_iter()
            .find(|s| *s == season)
            .filter(|_| (1940..=2100).contains(&year))
            .map(|s| (s, year))
            .ok_or_else(|| AppError::Validation("Invalid anime season".into()));
    }
    let today = chrono::Utc::now().date_naive();
    let year = u16::try_from(chrono::Datelike::year(&today)).unwrap_or(2026);
    Ok(season_of(chrono::Datelike::month(&today), year))
}

/// The season's entries in popularity order, each `AniList` id once.
fn entries(pages: Pages) -> Vec<ChartMedia> {
    let mut seen = HashSet::new();
    [pages.p1, pages.p2]
        .into_iter()
        .flatten()
        .flat_map(|p| p.media)
        .filter(|m| seen.insert(m.entry.id))
        .collect()
}

fn chart_entry(media: &ChartMedia, title: TitleSummary) -> ChartEntry {
    ChartEntry {
        title,
        format: media.entry.format.clone(),
        episodes: media.episodes,
        next_episode: media.next_airing_episode.as_ref().map(|n| n.episode),
        next_at: media
            .next_airing_episode
            .as_ref()
            .map(|n| n.airing_at.saturating_mul(1000)),
        studio: media.studios.nodes.first().map(|s| s.name.clone()),
    }
}

/// The season's chart; `send` gets it so far after each batch is matched, then once `done`.
pub async fn chart(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    season: &'static str,
    year: u16,
    send: impl Fn(SeasonChart),
) -> AppResult<()> {
    let body =
        serde_json::json!({ "query": QUERY, "variables": { "season": season, "year": year } });
    let key = format!("{ENDPOINT}#chart/{season}-{year}");
    let pages = serde_json::from_str::<Reply>(&graphql(pool, &key, FRESH_SECS, &body).await?)?
        .data
        .ok_or_else(|| AppError::Network("AniList sent no data".into()))?;
    let media = entries(pages);
    let references: Vec<(usize, super::catalog::Reference)> = media
        .iter()
        .enumerate()
        .map(|(i, m)| (i, reference(&m.entry)))
        .collect();
    let mut matched = futures_util::stream::iter(references)
        .map(|(i, reference)| async move { (i, match_title(tmdb, pool, &reference).await) })
        .buffered(MATCHES_AT_ONCE);
    let mut found: Vec<ChartEntry> = Vec::new();
    let mut shows = HashSet::new();
    let mut since = 0;
    while let Some((i, title)) = matched.next().await {
        // Several cours of one show are one TMDB show: the most popular stands for it.
        if let Some(title) = title.filter(|t| shows.insert(t.id.clone())) {
            found.push(chart_entry(&media[i], title));
            since += 1;
        }
        if since >= BATCH {
            since = 0;
            send(SeasonChart {
                season,
                year,
                entries: found.clone(),
                done: false,
            });
        }
    }
    send(SeasonChart {
        season,
        year,
        entries: found,
        done: true,
    });
    Ok(())
}

/// The seasons around one, for the page's arrows.
pub fn neighbours(season: &'static str, year: u16) -> ((&'static str, u16), (&'static str, u16)) {
    let previous = match season {
        "WINTER" => ("FALL", year.saturating_sub(1)),
        "SPRING" => ("WINTER", year),
        "SUMMER" => ("SPRING", year),
        _ => ("SUMMER", year),
    };
    (previous, next_season(season, year))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seasons_are_checked_and_default_to_this_one() {
        assert_eq!(pick(Some("FALL"), Some(2026)).unwrap(), ("FALL", 2026));
        assert!(pick(Some("AUTUMN"), Some(2026)).is_err());
        assert!(pick(Some("FALL"), Some(3000)).is_err());
        assert!(SEASONS.contains(&pick(None, None).unwrap().0));
        assert_eq!(
            neighbours("WINTER", 2027),
            (("FALL", 2026), ("SPRING", 2027))
        );
        assert_eq!(
            neighbours("FALL", 2026),
            (("SUMMER", 2026), ("WINTER", 2027))
        );
    }

    #[test]
    fn entries_keep_popularity_order_with_their_next_episode_and_studio() {
        let reply: Reply = serde_json::from_value(serde_json::json!({"data": {
            "p1": {"media": [
                {"id": 1, "format": "TV", "title": {"romaji": "A"}, "episodes": 12,
                 "nextAiringEpisode": {"episode": 9, "airingAt": 1_796_205_600},
                 "studios": {"nodes": [{"name": "MAPPA"}]}},
                {"id": 2, "format": "MOVIE", "title": {"romaji": "B"}}
            ]},
            "p2": {"media": [{"id": 1, "format": "TV", "title": {"romaji": "A"}}]}
        }}))
        .unwrap();
        let media = entries(reply.data.unwrap());
        assert_eq!(media.iter().map(|m| m.entry.id).collect::<Vec<_>>(), [1, 2]);
        let title = TitleSummary {
            id: "title:t9".into(),
            kind: super::super::model::TitleKind::Tv,
            tmdb: 9,
            title: "A".into(),
            original_title: "A".into(),
            year: None,
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating: None,
        };
        let entry = chart_entry(&media[0], title);
        assert_eq!(
            (
                entry.next_episode,
                entry.next_at,
                entry.studio.as_deref(),
                entry.episodes
            ),
            (Some(9), Some(1_796_205_600_000), Some("MAPPA"), Some(12))
        );
        assert_eq!(chart_entry(&media[1], entry.title.clone()).studio, None);
    }
}

//! Anime rows from `AniList` (trending, this season, next season, all-time popular, top rated),
//! each entry matched to its TMDB title so it opens the same pages as everything else. One
//! GraphQL request a refresh, cached for six hours in `titles_cache`. Entries that can't be matched
//! (often ones not on TMDB yet) are left out.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::Datelike as _;
use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::catalog::{Reference, match_title};
use super::content_filter;
use super::model::{TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use crate::db::titles as store;
use crate::errors::{AppError, AppResult};

pub(super) const ENDPOINT: &str = "https://graphql.anilist.co";
const CACHE_FOR_SECS: i64 = 6 * 3_600;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
const PER_ROW: u32 = 20;
const MATCHES_AT_ONCE: usize = 6;
const MAX_ALT_TITLES: usize = 3;

/// Rows in the order they show.
pub const ROWS: [&str; 5] = ["trending", "season", "upcoming", "popular", "top"];

const QUERY: &str = r"query ($season: MediaSeason, $year: Int, $nextSeason: MediaSeason, $nextYear: Int, $perPage: Int) {
  trending: Page(perPage: $perPage) { media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ...entry } }
  season: Page(perPage: $perPage) { media(type: ANIME, season: $season, seasonYear: $year, sort: POPULARITY_DESC, isAdult: false) { ...entry } }
  upcoming: Page(perPage: $perPage) { media(type: ANIME, season: $nextSeason, seasonYear: $nextYear, sort: POPULARITY_DESC, isAdult: false) { ...entry } }
  popular: Page(perPage: $perPage) { media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { ...entry } }
  top: Page(perPage: $perPage) { media(type: ANIME, sort: SCORE_DESC, isAdult: false) { ...entry } }
}
fragment entry on Media { id format seasonYear startDate { year } title { romaji english native } synonyms }";

#[derive(Deserialize)]
pub(super) struct Title {
    pub romaji: Option<String>,
    pub english: Option<String>,
    pub native: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct StartDate {
    pub year: Option<u16>,
}

/// The fields every `AniList` entry query asks for (`fragment entry`), enough to match it to TMDB.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Media {
    pub id: u64,
    pub format: Option<String>,
    pub season_year: Option<u16>,
    pub start_date: Option<StartDate>,
    pub title: Title,
    #[serde(default)]
    pub synonyms: Vec<String>,
}

#[derive(Deserialize)]
struct Page {
    #[serde(default)]
    media: Vec<Media>,
}

#[derive(Deserialize)]
struct Pages {
    trending: Option<Page>,
    season: Option<Page>,
    upcoming: Option<Page>,
    popular: Option<Page>,
    top: Option<Page>,
}

#[derive(Deserialize)]
struct Reply {
    data: Option<Pages>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AnimeRow {
    pub key: &'static str,
    pub items: Vec<TitleSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AnimeRowsUpdate {
    pub rows: Vec<AnimeRow>,
    pub done: bool,
}

/// `AniList`'s season for a month (1–12) and year: December already counts as next year's winter.
pub fn season_of(month: u32, year: u16) -> (&'static str, u16) {
    match month {
        12 => ("WINTER", year + 1),
        1 | 2 => ("WINTER", year),
        3..=5 => ("SPRING", year),
        6..=8 => ("SUMMER", year),
        _ => ("FALL", year),
    }
}

/// The season after `season`.
pub fn next_season(season: &str, year: u16) -> (&'static str, u16) {
    match season {
        "WINTER" => ("SPRING", year),
        "SPRING" => ("SUMMER", year),
        "SUMMER" => ("FALL", year),
        _ => ("WINTER", year + 1),
    }
}

pub(super) fn reference(media: &Media) -> Reference {
    let mut names: Vec<String> = [
        &media.title.english,
        &media.title.romaji,
        &media.title.native,
    ]
    .into_iter()
    .flatten()
    .cloned()
    .collect();
    names.extend(media.synonyms.iter().take(MAX_ALT_TITLES).cloned());
    let title = names.first().cloned().unwrap_or_default();
    Reference {
        kind: Some(if media.format.as_deref() == Some("MOVIE") {
            TitleKind::Movie
        } else {
            TitleKind::Tv
        }),
        title,
        alt_titles: names.into_iter().skip(1).collect(),
        year: media
            .season_year
            .or(media.start_date.as_ref().and_then(|d| d.year)),
        anilist: Some(media.id),
        ..Reference::default()
    }
}

fn now() -> (i64, u32, u16) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let date =
        chrono::DateTime::from_timestamp(i64::try_from(secs).unwrap_or(0), 0).unwrap_or_default();
    (
        i64::try_from(secs).unwrap_or(i64::MAX),
        date.month(),
        u16::try_from(date.year()).unwrap_or(2026),
    )
}

/// `AniList`'s answer to `body`, from the cache under `key` while younger than `fresh_secs` and
/// from `AniList` otherwise; a stale copy answers while `AniList` is down or busy.
pub(super) async fn graphql(
    pool: &SqlitePool,
    key: &str,
    fresh_secs: i64,
    body: &serde_json::Value,
) -> AppResult<String> {
    let (now, ..) = now();
    // With adult titles shown the filter comes out, and the answer is kept apart from the other.
    let adult = content_filter::show_adult();
    let key = if adult {
        format!("{key}+adult")
    } else {
        key.to_string()
    };
    let key = key.as_str();
    let mut body = body.clone();
    if adult
        && let Some(query) = body
            .get("query")
            .and_then(|q| q.as_str())
            .map(content_filter::without_adult_filter)
    {
        body["query"] = serde_json::Value::String(query);
    }
    let cached = store::cache_get(pool, key).await?;
    if let Some(hit) = cached
        .as_ref()
        .filter(|hit| now - hit.fetched_at < fresh_secs)
    {
        return Ok(hit.body.clone());
    }
    let fetched = async {
        let response = crate::api::http::shared_client()
            .post(ENDPOINT)
            .timeout(REQUEST_TIMEOUT)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header(reqwest::header::ACCEPT, "application/json")
            .body(body.to_string())
            .send()
            .await
            .map_err(|e| AppError::Network(format!("AniList: {}", e.without_url())))?;
        if response.status().as_u16() == 429 {
            return Err(AppError::RateLimited(
                "AniList is rate limiting requests".into(),
            ));
        }
        if !response.status().is_success() {
            return Err(AppError::Network(format!(
                "AniList answered {}",
                response.status().as_u16()
            )));
        }
        let text = response
            .text()
            .await
            .map_err(|e| AppError::Network(format!("AniList: {}", e.without_url())))?;
        // GraphQL errors come back as 200 without data; they mustn't be cached as an answer.
        let has_data = serde_json::from_str::<serde_json::Value>(&text)
            .is_ok_and(|v| v.get("data").is_some_and(|d| !d.is_null()));
        if has_data {
            Ok(text)
        } else {
            Err(AppError::Network("AniList sent no data".into()))
        }
    }
    .await;
    match fetched {
        Ok(text) => {
            store::cache_put(pool, key, &text, None, now).await?;
            Ok(text)
        }
        Err(error) => cached.map(|hit| hit.body).ok_or(error),
    }
}

/// The five rows' entries.
async fn pages(pool: &SqlitePool) -> AppResult<Pages> {
    let (_, month, year) = now();
    let (season, season_year) = season_of(month, year);
    let (next, next_year) = next_season(season, season_year);
    let body = serde_json::json!({
        "query": QUERY,
        "variables": { "season": season, "year": season_year, "nextSeason": next, "nextYear": next_year, "perPage": PER_ROW },
    });
    let key = format!("{ENDPOINT}#rows/{season}-{season_year}");
    let text = graphql(pool, &key, CACHE_FOR_SECS, &body).await?;
    serde_json::from_str::<Reply>(&text)?
        .data
        .ok_or_else(|| AppError::Network("AniList sent no data".into()))
}

async fn row(tmdb: &Tmdb, pool: &SqlitePool, key: &'static str, page: Option<Page>) -> AnimeRow {
    let media = page.map(|p| p.media).unwrap_or_default();
    let found: Vec<TitleSummary> = futures_util::stream::iter(media)
        .map(|entry| async move { match_title(tmdb, pool, &reference(&entry)).await })
        .buffered(MATCHES_AT_ONCE)
        .filter_map(|found| async move { found })
        .collect()
        .await;
    let mut seen = std::collections::HashSet::new();
    AnimeRow {
        key,
        // Several cours of one show are one TMDB show.
        items: found
            .into_iter()
            .filter(|t| seen.insert(t.id.clone()))
            .collect(),
    }
}

/// The anime rows in order; `send` gets the rows so far after each one is matched.
pub async fn rows(tmdb: &Tmdb, pool: &SqlitePool, send: impl Fn(AnimeRowsUpdate)) -> AppResult<()> {
    let Pages {
        trending,
        season,
        upcoming,
        popular,
        top,
    } = pages(pool).await?;
    let mut done = Vec::new();
    for (key, page) in ROWS
        .into_iter()
        .zip([trending, season, upcoming, popular, top])
    {
        let matched = row(tmdb, pool, key, page).await;
        if !matched.items.is_empty() {
            done.push(matched);
            send(AnimeRowsUpdate {
                rows: done.clone(),
                done: false,
            });
        }
    }
    send(AnimeRowsUpdate {
        rows: done,
        done: true,
    });
    Ok(())
}

/// `AniList` ids of `MyAnimeList` entries, 50 to a request, for importing a `MyAnimeList` list.
pub async fn ids_for_mal(
    pool: &SqlitePool,
    mal: &[u64],
) -> AppResult<std::collections::HashMap<u64, u64>> {
    const PER_PAGE: usize = 50;
    const MAL_QUERY: &str = "query ($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) { id idMal } } }";
    #[derive(Deserialize)]
    struct Entry {
        id: u64,
        #[serde(rename = "idMal")]
        id_mal: Option<u64>,
    }
    #[derive(Deserialize)]
    struct Media {
        media: Vec<Entry>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "PascalCase")]
    struct Data {
        page: Media,
    }
    #[derive(Deserialize)]
    struct Reply {
        data: Option<Data>,
    }
    let mut out = std::collections::HashMap::new();
    for ids in mal.chunks(PER_PAGE) {
        let key = format!(
            "{ENDPOINT}#mal:{}",
            ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",")
        );
        let body = serde_json::json!({ "query": MAL_QUERY, "variables": { "ids": ids } });
        let text = graphql(pool, &key, 7 * 24 * 3_600, &body).await?;
        let reply: Reply = serde_json::from_str(&text)?;
        for entry in reply.data.into_iter().flat_map(|d| d.page.media) {
            if let Some(mal) = entry.id_mal {
                out.insert(mal, entry.id);
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seasons_follow_anilist() {
        assert_eq!(season_of(11, 2026), ("FALL", 2026));
        assert_eq!(season_of(12, 2026), ("WINTER", 2027));
        assert_eq!(season_of(1, 2027), ("WINTER", 2027));
        assert_eq!(season_of(4, 2027), ("SPRING", 2027));
        assert_eq!(next_season("FALL", 2026), ("WINTER", 2027));
        assert_eq!(next_season("WINTER", 2027), ("SPRING", 2027));
    }

    #[test]
    fn entries_become_references_with_every_name() {
        let media: Media = serde_json::from_value(serde_json::json!({
            "id": 16498, "format": "TV", "seasonYear": 2013,
            "title": {"romaji": "Shingeki no Kyojin", "english": "Attack on Titan", "native": "進撃の巨人"},
            "synonyms": ["AoT", "SnK"]
        }))
        .unwrap();
        let reference = reference(&media);
        assert_eq!(reference.title, "Attack on Titan");
        assert_eq!(
            reference.alt_titles,
            ["Shingeki no Kyojin", "進撃の巨人", "AoT", "SnK"]
        );
        assert_eq!(
            (reference.kind, reference.year, reference.anilist),
            (Some(TitleKind::Tv), Some(2013), Some(16498))
        );
        let film: Media = serde_json::from_value(serde_json::json!({"id": 1, "format": "MOVIE", "title": {"romaji": "Kimi no Na wa."}, "startDate": {"year": 2016}})).unwrap();
        assert_eq!(
            (reference_kind(&film), super::reference(&film).year),
            (Some(TitleKind::Movie), Some(2016))
        );
    }

    fn reference_kind(media: &Media) -> Option<TitleKind> {
        super::reference(media).kind
    }
}

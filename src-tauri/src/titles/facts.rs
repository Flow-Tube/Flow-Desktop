//! What Pick for me and dynamic lists filter saved titles on, which a library row doesn't keep:
//! runtime, genres, companies, language and the services that stream it in the content country.
//! Read from the details TMDB already sent (the same cache entry the title page uses) and kept a
//! week in `title_facts`, since services change.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::{TitleKind, raw};
use super::tmdb::Tmdb;
use crate::api::http::bounded_join;
use crate::errors::AppResult;

const FRESH_MS: i64 = 7 * 24 * 60 * 60 * 1000;
const AT_ONCE: usize = 4;
/// More titles than this in one ask are left out rather than sent to TMDB.
pub const MAX_TITLES: usize = 2_000;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TitleFacts {
    /// Minutes; for a show, a usual episode.
    pub runtime: Option<u32>,
    pub genres: Vec<u32>,
    /// Production companies, and a show's networks.
    pub companies: Vec<u64>,
    pub language: String,
    pub year: Option<u16>,
    pub score: Option<f32>,
    /// Services that stream it in the content country: subscription, free and with ads.
    pub providers: Vec<u64>,
}

fn median(mut minutes: Vec<u32>) -> Option<u32> {
    minutes.retain(|m| *m > 0);
    minutes.sort_unstable();
    minutes.get(minutes.len() / 2).copied()
}

/// A show's usual episode when TMDB no longer fills `episode_run_time`: the middle length of
/// its newest season, since a finale often runs double.
async fn newest_season_length(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    show: u64,
    details: &raw::Details,
) -> Option<u32> {
    let newest = details.last_episode_to_air.as_ref()?;
    let season = tmdb.season(pool, show, newest.season_number).await.ok();
    season
        .and_then(|s| median(s.episodes.iter().filter_map(|e| e.runtime_min).collect()))
        .or(newest.runtime)
}

fn year(date: Option<&str>) -> Option<u16> {
    date.and_then(|d| d.get(..4)).and_then(|y| y.parse().ok())
}

impl TitleFacts {
    fn read(details: &raw::Details, kind: TitleKind, region: &str) -> Self {
        let runtime = match kind {
            TitleKind::Movie => details.runtime,
            TitleKind::Tv => median(details.episode_run_time.clone()),
        }
        .filter(|m| *m > 0);
        let extras = &details.extras;
        let mut providers: Vec<u64> = extras
            .watch_providers
            .results
            .get(region)
            .map(|c| {
                c.flatrate
                    .iter()
                    .chain(&c.free)
                    .chain(&c.ads)
                    .map(|p| p.provider_id)
                    .collect()
            })
            .unwrap_or_default();
        providers.sort_unstable();
        providers.dedup();
        let item = &details.item;
        Self {
            runtime,
            genres: details.genres.iter().map(|g| g.id).collect(),
            companies: extras
                .production_companies
                .iter()
                .chain(&extras.networks)
                .map(|c| c.id)
                .collect(),
            language: details.original_language.clone(),
            year: year(
                item.release_date
                    .as_deref()
                    .or(item.first_air_date.as_deref()),
            ),
            score: item.vote_average.filter(|s| *s > 0.0),
            providers,
        }
    }
}

fn kind_of(id: TitleId) -> Option<(TitleKind, u64)> {
    match id {
        TitleId::Movie(tmdb) => Some((TitleKind::Movie, tmdb)),
        TitleId::Show(tmdb) => Some((TitleKind::Tv, tmdb)),
        TitleId::Episode { .. } => None,
    }
}

async fn cached(
    pool: &SqlitePool,
    region: &str,
    now: i64,
) -> AppResult<HashMap<String, TitleFacts>> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT title_id, facts FROM title_facts WHERE region = ? AND fetched_at > ?",
    )
    .bind(region)
    .bind(now - FRESH_MS)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(id, json)| Some((id, serde_json::from_str(&json).ok()?)))
        .collect())
}

async fn fetch(tmdb: &Tmdb, pool: &SqlitePool, id: TitleId, now: i64) -> Option<TitleFacts> {
    let (kind, number) = kind_of(id)?;
    let details = tmdb.raw_details(pool, kind, number).await.ok()?;
    let mut facts = TitleFacts::read(&details, kind, tmdb.region());
    if kind == TitleKind::Tv && facts.runtime.is_none() {
        facts.runtime = newest_season_length(tmdb, pool, number, &details).await;
    }
    let json = serde_json::to_string(&facts).ok()?;
    let saved = sqlx::query(
        "INSERT INTO title_facts (title_id, region, facts, fetched_at) VALUES (?, ?, ?, ?) \
         ON CONFLICT(title_id) DO UPDATE SET region = excluded.region, facts = excluded.facts, \
         fetched_at = excluded.fetched_at",
    )
    .bind(id.to_string())
    .bind(tmdb.region())
    .bind(json)
    .bind(now)
    .execute(pool)
    .await;
    if let Err(error) = saved {
        tracing::warn!(title = %id, %error, "Couldn't keep a title's facts");
    }
    Some(facts)
}

/// The facts of each movie or show in `ids`, by title id. Titles TMDB can't answer for are left
/// out, so a filter skips them instead of failing the whole list.
pub async fn facts(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    ids: &[TitleId],
    now: i64,
) -> AppResult<HashMap<String, TitleFacts>> {
    let mut known = cached(pool, tmdb.region(), now).await?;
    known.retain(|id, _| ids.iter().any(|wanted| wanted.to_string() == *id));
    let missing: Vec<TitleId> = ids
        .iter()
        .copied()
        .filter(|id| kind_of(*id).is_some() && !known.contains_key(&id.to_string()))
        .take(MAX_TITLES)
        .collect();
    let fetched = bounded_join(0..missing.len(), AT_ONCE, |i| {
        let id = missing[i];
        async move {
            fetch(tmdb, pool, id, now)
                .await
                .map(|f| (id.to_string(), f))
        }
    })
    .await;
    known.extend(fetched.into_iter().flatten());
    Ok(known)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn details(json: &str) -> raw::Details {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn a_shows_runtime_is_its_usual_episode_and_services_come_from_the_country() {
        let show = details(
            r#"{"id": 2316, "name": "The Office", "first_air_date": "2005-03-24", "vote_average": 8.6,
            "episode_run_time": [30, 22, 21], "genres": [{"id": 35, "name": "Comedy"}],
            "original_language": "en", "networks": [{"id": 6, "name": "NBC"}],
            "watch/providers": {"results": {
                "US": {"flatrate": [{"provider_id": 2, "provider_name": "Peacock"}],
                       "ads": [{"provider_id": 2, "provider_name": "Peacock"}],
                       "buy": [{"provider_id": 3, "provider_name": "Store"}]},
                "GB": {"flatrate": [{"provider_id": 8, "provider_name": "Netflix"}]}}}}"#,
        );
        let facts = TitleFacts::read(&show, TitleKind::Tv, "US");
        assert_eq!(facts.runtime, Some(22));
        assert_eq!(facts.genres, vec![35]);
        assert_eq!(facts.companies, vec![6]);
        assert_eq!(facts.year, Some(2005));
        assert_eq!(facts.providers, vec![2], "buying isn't streaming");
    }

    #[test]
    fn the_middle_length_skips_a_double_finale_and_zeros() {
        assert_eq!(median(vec![22, 0, 21, 44, 22]), Some(22));
        assert_eq!(median(vec![0]), None);
    }

    #[test]
    fn a_movie_with_no_runtime_has_none() {
        let movie = details(r#"{"id": 1, "title": "Soon", "runtime": 0}"#);
        let facts = TitleFacts::read(&movie, TitleKind::Movie, "US");
        assert_eq!(facts.runtime, None);
        assert_eq!(facts.score, None);
    }

    #[tokio::test]
    async fn fresh_rows_are_read_back_for_the_same_country_only() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let facts = TitleFacts {
            runtime: Some(98),
            ..TitleFacts::default()
        };
        sqlx::query("INSERT INTO title_facts VALUES ('title:m1', 'US', ?, 1000)")
            .bind(serde_json::to_string(&facts).unwrap())
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(cached(&pool, "US", 2000).await.unwrap()["title:m1"], facts);
        assert!(cached(&pool, "GB", 2000).await.unwrap().is_empty());
        assert!(
            cached(&pool, "US", 1000 + FRESH_MS)
                .await
                .unwrap()
                .is_empty()
        );
    }
}

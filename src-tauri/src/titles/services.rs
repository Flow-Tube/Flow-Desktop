//! The streaming services TMDB lists for the content country, for "My streaming services" (Q10):
//! movies' and shows' lists together, in TMDB's order for that country.

use std::collections::HashMap;

use serde::Deserialize;
use sqlx::SqlitePool;

use super::extras::WatchProvider;
use super::tmdb::Tmdb;
use crate::errors::AppResult;

#[derive(Deserialize)]
struct Listed {
    provider_id: u64,
    #[serde(default)]
    provider_name: String,
    logo_path: Option<String>,
    #[serde(default)]
    display_priorities: HashMap<String, i64>,
    #[serde(default)]
    display_priority: i64,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    results: Vec<Listed>,
}

fn merge(lists: Vec<Vec<Listed>>, region: &str) -> Vec<WatchProvider> {
    let mut seen = std::collections::HashSet::new();
    let mut all: Vec<Listed> = lists
        .into_iter()
        .flatten()
        .filter(|p| !p.provider_name.trim().is_empty() && seen.insert(p.provider_id))
        .collect();
    all.sort_by_key(|p| {
        (
            p.display_priorities
                .get(region)
                .copied()
                .unwrap_or(p.display_priority),
            p.provider_id,
        )
    });
    all.into_iter()
        .map(|p| WatchProvider {
            id: p.provider_id,
            name: p.provider_name.trim().to_string(),
            logo: super::model::image(p.logo_path.as_deref(), "w92"),
        })
        .collect()
}

pub async fn services(tmdb: &Tmdb, pool: &SqlitePool) -> AppResult<Vec<WatchProvider>> {
    let params = [("watch_region", tmdb.region().to_string())];
    let mut lists = Vec::new();
    for path in ["/watch/providers/movie", "/watch/providers/tv"] {
        let body = tmdb.details_json_with(pool, path, &params).await?;
        lists.push(serde_json::from_str::<Answer>(&body)?.results);
    }
    Ok(merge(lists, tmdb.region()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listed(json: &str) -> Vec<Listed> {
        serde_json::from_str::<Answer>(json).unwrap().results
    }

    #[test]
    fn movie_and_show_lists_join_once_in_the_countrys_order() {
        let movies = listed(
            r#"{"results": [
                {"provider_id": 337, "provider_name": "Disney Plus", "logo_path": "/d.jpg", "display_priorities": {"GB": 1, "US": 3}},
                {"provider_id": 8, "provider_name": "Netflix", "logo_path": "/n.jpg", "display_priorities": {"US": 1}}]}"#,
        );
        let shows = listed(
            r#"{"results": [
                {"provider_id": 8, "provider_name": "Netflix", "display_priorities": {"US": 1}},
                {"provider_id": 15, "provider_name": "Hulu", "display_priority": 2},
                {"provider_id": 99, "provider_name": " "}]}"#,
        );
        let merged = merge(vec![movies, shows], "US");
        let names: Vec<&str> = merged.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["Netflix", "Hulu", "Disney Plus"]);
        assert!(
            merged[0]
                .logo
                .as_deref()
                .is_some_and(|l| l.ends_with("/n.jpg"))
        );
    }
}

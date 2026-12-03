//! Dynamic lists (Q12): a list kept as rules, its titles worked out when it opens. "Everything on
//! TMDB" runs the rules as a discover search; "Only my titles" is filtered on the frontend from the
//! library and the facts cache, so only the first is here.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::browse::read_lists;
use super::browse_filters::{BrowseFilters, Params, discover_list};
use super::model::{SearchPage, TitleKind};
use super::tmdb::Tmdb;
use crate::errors::{AppError, AppResult};

/// More of the viewer's services than this in one ask are refused.
pub const MAX_SERVICES: usize = 50;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RulesScope {
    /// A TMDB discover search.
    #[default]
    Tmdb,
    /// The viewer's own library.
    Mine,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ListRules {
    pub scope: RulesScope,
    /// Only movies or only shows; both when unset.
    pub kind: Option<TitleKind>,
    pub filters: BrowseFilters,
    /// Only titles on the viewer's streaming services, which the caller passes in.
    pub my_services: bool,
    pub hide_finished: bool,
}

impl ListRules {
    pub fn validate(&self) -> AppResult<()> {
        self.filters.validate()
    }
}

fn kinds(rules: &ListRules) -> Vec<TitleKind> {
    match rules.kind {
        Some(kind) => vec![kind],
        None => vec![TitleKind::Movie, TitleKind::Tv],
    }
}

/// The discover searches for the rules, one per kind.
fn searches(
    rules: &ListRules,
    services: &[u64],
    region: &str,
    today: chrono::NaiveDate,
) -> Vec<(&'static str, Option<TitleKind>, Params)> {
    let mut base: Params = vec![
        ("sort_by", "popularity.desc".to_string()),
        ("vote_count.gte", "20".to_string()),
    ];
    // A dynamic list matches any picked genre, unlike See all, where each one narrows the list.
    // TMDB numbers movie and show genres apart, so one the kind lacks simply matches nothing.
    if !rules.filters.genres.is_empty() {
        let ids: Vec<String> = rules.filters.genres.iter().map(u32::to_string).collect();
        base.push(("with_genres", ids.join("|")));
    }
    let filters = BrowseFilters {
        genres: Vec::new(),
        ..rules.filters.clone()
    };
    if rules.my_services && !services.is_empty() {
        let ids: Vec<String> = services.iter().map(u64::to_string).collect();
        base.push(("with_watch_providers", ids.join("|")));
        base.push(("watch_region", region.to_string()));
        base.push((
            "with_watch_monetization_types",
            "flatrate|free|ads".to_string(),
        ));
    }
    kinds(rules)
        .into_iter()
        .filter_map(|kind| {
            let (path, released) = match kind {
                TitleKind::Movie => ("/discover/movie", "primary_release_date.lte"),
                TitleKind::Tv => ("/discover/tv", "first_air_date.lte"),
            };
            // Only what's out, unless the rules end at a year of their own.
            let mut base = base.clone();
            base.push((released, today.format("%Y-%m-%d").to_string()));
            discover_list(path, kind, &base, &filters, &[], today)
                .map(|(path, params)| (path, Some(kind), params))
        })
        .collect()
}

async fn finished(pool: &SqlitePool) -> AppResult<HashSet<String>> {
    let ids: Vec<String> =
        sqlx::query_scalar("SELECT id FROM title_library WHERE status = 'completed'")
            .fetch_all(pool)
            .await?;
    Ok(ids.into_iter().collect())
}

/// Page `page` of a TMDB-scoped dynamic list.
pub async fn page(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    rules: &ListRules,
    services: &[u64],
    page: u32,
) -> AppResult<SearchPage> {
    rules.validate()?;
    if services.len() > MAX_SERVICES {
        return Err(AppError::Validation("Too many services".into()));
    }
    if rules.my_services && services.is_empty() {
        return Ok(SearchPage {
            items: Vec::new(),
            page: 1,
            total_pages: 1,
        });
    }
    let today = chrono::Utc::now().date_naive();
    let lists = searches(rules, services, tmdb.region(), today);
    let mut found = read_lists(tmdb, pool, lists, page).await?;
    if rules.hide_finished {
        let done = finished(pool).await?;
        found.items.retain(|item| !done.contains(&item.id));
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn param<'a>(params: &'a Params, name: &str) -> Option<&'a str> {
        params
            .iter()
            .find(|(k, _)| *k == name)
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn rules_become_one_discover_search_per_kind_with_the_viewers_services() {
        let rules = ListRules {
            kind: Some(TitleKind::Movie),
            filters: BrowseFilters {
                genres: vec![878, 10765],
                year_from: Some(1990),
                year_to: Some(1999),
                ..BrowseFilters::default()
            },
            my_services: true,
            ..ListRules::default()
        };
        let today = chrono::NaiveDate::from_ymd_opt(2026, 12, 3).unwrap();
        let found = searches(&rules, &[8, 337], "US", today);
        assert_eq!(found.len(), 1);
        let (path, kind, params) = &found[0];
        assert_eq!(*path, "/discover/movie");
        assert_eq!(*kind, Some(TitleKind::Movie));
        assert_eq!(param(params, "with_genres"), Some("878|10765"));
        assert_eq!(
            param(params, "primary_release_date.gte"),
            Some("1990-01-01")
        );
        assert_eq!(param(params, "with_watch_providers"), Some("8|337"));
        assert_eq!(
            param(params, "primary_release_date.lte"),
            Some("1999-12-31"),
            "the rules' own end year wins"
        );
        assert_eq!(param(params, "watch_region"), Some("US"));

        let mixed = ListRules {
            filters: BrowseFilters {
                genres: vec![28, 10759],
                ..BrowseFilters::default()
            },
            ..ListRules::default()
        };
        assert_eq!(
            searches(&mixed, &[], "US", today).len(),
            2,
            "a show-only genre doesn't drop the movie search"
        );
        let both = searches(&ListRules::default(), &[], "US", today);
        assert_eq!(both.len(), 2);
        assert!(param(&both[0].2, "with_watch_providers").is_none());
        assert_eq!(param(&both[1].2, "first_air_date.lte"), Some("2026-12-03"));
    }

    #[test]
    fn rules_read_back_from_what_the_frontend_sends() {
        let rules: ListRules = serde_json::from_str(
            r#"{"scope": "mine", "kind": "tv", "filters": {"maxRuntime": 30}, "hideFinished": true}"#,
        )
        .unwrap();
        assert_eq!(rules.scope, RulesScope::Mine);
        assert_eq!(rules.filters.max_runtime, Some(30));
        assert!(rules.hide_finished && !rules.my_services);
    }
}

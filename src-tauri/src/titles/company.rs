//! A studio's or a TV network's header for its page: logo, name, country and description. The
//! titles under it are the `company:` and `network:` See all lists in `browse`.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::model::image;
use super::tmdb::Tmdb;
use crate::errors::AppResult;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CompanyKind {
    /// A studio or production company: its movies and shows.
    Company,
    /// A TV network or streaming service: the shows it airs.
    Network,
}

#[derive(Deserialize)]
struct RawCompany {
    id: u64,
    #[serde(default)]
    name: String,
    logo_path: Option<String>,
    origin_country: Option<String>,
    headquarters: Option<String>,
    description: Option<String>,
    homepage: Option<String>,
    parent_company: Option<RawParent>,
}

#[derive(Deserialize)]
struct RawParent {
    id: u64,
    #[serde(default)]
    name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Parent {
    pub id: u64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompanyPage {
    pub id: u64,
    pub kind: CompanyKind,
    pub name: String,
    pub logo: Option<String>,
    /// An ISO 3166 country code.
    pub country: Option<String>,
    pub headquarters: Option<String>,
    pub description: Option<String>,
    pub homepage: Option<String>,
    pub parent: Option<Parent>,
}

fn text(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn company_page(raw: RawCompany, kind: CompanyKind) -> CompanyPage {
    CompanyPage {
        id: raw.id,
        kind,
        name: raw.name,
        logo: image(raw.logo_path.as_deref(), "w300"),
        country: text(raw.origin_country),
        headquarters: text(raw.headquarters),
        description: text(raw.description),
        homepage: text(raw.homepage)
            .filter(|h| h.starts_with("https://") || h.starts_with("http://")),
        parent: raw
            .parent_company
            .filter(|p| !p.name.trim().is_empty())
            .map(|p| Parent {
                id: p.id,
                name: p.name,
            }),
    }
}

pub fn path(kind: CompanyKind, id: u64) -> String {
    match kind {
        CompanyKind::Company => format!("/company/{id}"),
        CompanyKind::Network => format!("/network/{id}"),
    }
}

pub async fn company(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    kind: CompanyKind,
    id: u64,
) -> AppResult<CompanyPage> {
    let body = tmdb.details_json(pool, &path(kind, id)).await?;
    Ok(company_page(serde_json::from_str(&body)?, kind))
}

/// A film shorter than this is a short, which a studio's count leaves out (the Academy's line).
const FEATURE_MINUTES: u32 = 40;

/// What a studio's "X of Y watched" counts: its feature films, or a network's shows, already out.
fn released_list(
    kind: CompanyKind,
    id: u64,
    today: &str,
) -> (&'static str, Vec<(&'static str, String)>) {
    match kind {
        CompanyKind::Company => (
            "/discover/movie",
            vec![
                ("with_companies", id.to_string()),
                ("primary_release_date.lte", today.to_string()),
                ("with_runtime.gte", FEATURE_MINUTES.to_string()),
            ],
        ),
        CompanyKind::Network => (
            "/discover/tv",
            vec![
                ("with_networks", id.to_string()),
                ("first_air_date.lte", today.to_string()),
            ],
        ),
    }
}

/// How many feature films a studio has released, or shows a network has aired, by TMDB's count.
pub async fn released_count(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    kind: CompanyKind,
    id: u64,
) -> AppResult<u32> {
    let today = chrono::Local::now()
        .date_naive()
        .format("%Y-%m-%d")
        .to_string();
    let (path, params) = released_list(kind, id, &today);
    tmdb.list_total(pool, path, &params).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_company_keeps_only_what_it_has() {
        let raw: RawCompany = serde_json::from_value(serde_json::json!({
            "id": 420, "name": "Marvel Studios", "logo_path": "/hUzeosd33nzE5MCNsZxCGEKTXaQ.png",
            "origin_country": "US", "headquarters": "Burbank, California", "description": " ",
            "homepage": "javascript:alert(1)", "parent_company": {"id": 2, "name": "Walt Disney Pictures"}
        }))
        .unwrap();
        let page = company_page(raw, CompanyKind::Company);
        assert_eq!(page.name, "Marvel Studios");
        assert!(page.logo.is_some_and(|l| l.contains("/w300/")));
        assert_eq!(page.description, None);
        assert_eq!(page.homepage, None);
        assert_eq!(page.parent.map(|p| p.id), Some(2));
        assert_eq!(path(CompanyKind::Network, 49), "/network/49");
    }

    #[test]
    fn a_studio_counts_released_movies_and_a_network_aired_shows() {
        let (path, params) = released_list(CompanyKind::Company, 10342, "2026-12-04");
        assert_eq!(path, "/discover/movie");
        assert!(params.contains(&("with_companies", "10342".to_string())));
        assert!(params.contains(&("primary_release_date.lte", "2026-12-04".to_string())));
        assert!(params.contains(&("with_runtime.gte", "40".to_string())));
        let (path, params) = released_list(CompanyKind::Network, 49, "2026-12-04");
        assert_eq!(path, "/discover/tv");
        assert!(params.contains(&("with_networks", "49".to_string())));
        assert!(params.contains(&("first_air_date.lte", "2026-12-04".to_string())));
    }
}

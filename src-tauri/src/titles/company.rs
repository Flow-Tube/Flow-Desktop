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
}

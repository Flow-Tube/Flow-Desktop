//! A movie collection (franchise) in release order, and the names of TMDB keywords for their
//! See all pages.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::model::{TitleKind, TitleSummary, image, raw::ListItem};
use super::tmdb::Tmdb;
use crate::errors::AppResult;

#[derive(Deserialize)]
struct RawCollection {
    id: u64,
    #[serde(default)]
    name: String,
    #[serde(default)]
    overview: String,
    backdrop_path: Option<String>,
    #[serde(default)]
    parts: Vec<ListItem>,
}

#[derive(Deserialize)]
struct RawKeyword {
    #[serde(default)]
    name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CollectionPage {
    pub id: u64,
    pub name: String,
    pub overview: String,
    pub backdrop: Option<String>,
    /// Released parts first, oldest first, then the ones without a date.
    pub parts: Vec<TitleSummary>,
}

fn collection_page(raw: RawCollection) -> CollectionPage {
    let mut dated: Vec<(Option<String>, TitleSummary)> = raw
        .parts
        .iter()
        .filter_map(|part| {
            let date = part.release_date.clone().filter(|d| !d.is_empty());
            Some((date, part.summary(Some(TitleKind::Movie))?))
        })
        .collect();
    dated.sort_by(|(a, _), (b, _)| match (a, b) {
        (Some(a), Some(b)) => a.cmp(b),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => std::cmp::Ordering::Equal,
    });
    CollectionPage {
        id: raw.id,
        name: raw.name,
        overview: raw.overview,
        backdrop: image(raw.backdrop_path.as_deref(), "w1280"),
        parts: dated.into_iter().map(|(_, part)| part).collect(),
    }
}

pub async fn collection(tmdb: &Tmdb, pool: &SqlitePool, id: u64) -> AppResult<CollectionPage> {
    let body = tmdb
        .details_json(pool, &format!("/collection/{id}"))
        .await?;
    Ok(collection_page(serde_json::from_str(&body)?))
}

pub async fn keyword_name(tmdb: &Tmdb, pool: &SqlitePool, id: u64) -> AppResult<String> {
    let body = tmdb.details_json(pool, &format!("/keyword/{id}")).await?;
    Ok(serde_json::from_str::<RawKeyword>(&body)?.name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parts_come_in_release_order_with_undated_ones_last() {
        let raw: RawCollection = serde_json::from_value(serde_json::json!({
            "id": 726_871, "name": "Dune Collection",
            "parts": [
                {"id": 3, "title": "Dune: Part Three"},
                {"id": 2, "title": "Dune: Part Two", "release_date": "2024-02-27"},
                {"id": 1, "title": "Dune", "release_date": "2021-09-15"}
            ]
        }))
        .unwrap();
        let page = collection_page(raw);
        assert_eq!(
            page.parts.iter().map(|p| p.tmdb).collect::<Vec<_>>(),
            [1, 2, 3]
        );
        assert_eq!(page.name, "Dune Collection");
    }
}

//! The slides at the top of the Movies & TV page: this week's trending movies and shows with a
//! wide backdrop, built from their details so each has its logo, rating line and trailer.

use futures_util::StreamExt as _;
use serde::Serialize;
use sqlx::SqlitePool;

use super::browse;
use super::browse_filters::BrowseFilters;
use super::extras::Trailer;
use super::model::{TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use crate::errors::AppResult;

const SLIDES: usize = 8;
/// Trending titles read; some lack a backdrop or a logo.
const CANDIDATES: usize = 14;
const AT_ONCE: usize = 6;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeroSlide {
    #[serde(flatten)]
    pub title: TitleSummary,
    /// The full-size backdrop, for a hero as wide as the window.
    pub backdrop_large: Option<String>,
    pub logo: Option<String>,
    pub certification: Option<String>,
    pub genres: Vec<String>,
    pub runtime_min: Option<u32>,
    pub season_count: Option<u32>,
    /// A show's first regular season, which Play starts when nothing was watched.
    pub first_season: Option<u32>,
    pub trailer: Option<Trailer>,
}

fn large(backdrop: Option<&str>) -> Option<String> {
    backdrop.map(|b| b.replacen("/w1280/", "/original/", 1))
}

/// A slide for a trending title; none for one without a backdrop or above the age limit.
async fn slide(tmdb: &Tmdb, pool: &SqlitePool, item: TitleSummary) -> Option<HeroSlide> {
    item.backdrop.as_ref()?;
    Some(match item.kind {
        TitleKind::Movie => {
            let m = tmdb
                .movie(pool, item.tmdb)
                .await
                .ok()
                .filter(|m| !m.above_limit)?;
            HeroSlide {
                backdrop_large: large(m.summary.backdrop.as_deref()),
                logo: m.extras.logo,
                certification: m.certification,
                genres: m.genres,
                runtime_min: m.runtime_min,
                season_count: None,
                first_season: None,
                trailer: m.extras.trailer,
                title: m.summary,
            }
        }
        TitleKind::Tv => {
            let s = tmdb
                .show(pool, item.tmdb)
                .await
                .ok()
                .filter(|s| !s.above_limit)?;
            HeroSlide {
                backdrop_large: large(s.summary.backdrop.as_deref()),
                logo: s.extras.logo,
                certification: s.certification,
                genres: s.genres,
                runtime_min: None,
                season_count: s.extras.season_count,
                first_season: s
                    .seasons
                    .iter()
                    .filter(|x| x.number > 0 && x.episode_count > 0)
                    .map(|x| x.number)
                    .min(),
                trailer: s.extras.trailer,
                title: s.summary,
            }
        }
    })
}

/// Slides with a logo lead; titles without one only fill in when too few have one.
fn pick(mut slides: Vec<HeroSlide>) -> Vec<HeroSlide> {
    slides.sort_by_key(|s| s.logo.is_none());
    slides.truncate(SLIDES);
    slides
}

pub async fn slides(tmdb: &Tmdb, pool: &SqlitePool) -> AppResult<Vec<HeroSlide>> {
    let trending = browse::page(tmdb, pool, "trending", 1, &BrowseFilters::default())
        .await?
        .page
        .items;
    let built: Vec<HeroSlide> = futures_util::stream::iter(trending.into_iter().take(CANDIDATES))
        .map(|item| slide(tmdb, pool, item))
        .buffered(AT_ONCE)
        .filter_map(|s| async move { s })
        .collect()
        .await;
    Ok(pick(built))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slide(tmdb: u64, logo: bool) -> HeroSlide {
        HeroSlide {
            title: TitleSummary {
                id: format!("title:m{tmdb}"),
                kind: TitleKind::Movie,
                tmdb,
                title: String::new(),
                original_title: String::new(),
                year: None,
                overview: String::new(),
                poster: None,
                backdrop: None,
                rating: None,
            },
            backdrop_large: None,
            logo: logo.then(String::new),
            certification: None,
            genres: vec![],
            runtime_min: None,
            season_count: None,
            first_season: None,
            trailer: None,
        }
    }

    #[test]
    fn slides_with_logos_lead_in_trending_order() {
        let picked = pick((1..=10).map(|n| slide(n, n % 3 != 0)).collect());
        assert_eq!(
            picked.iter().map(|s| s.title.tmdb).collect::<Vec<_>>(),
            [1, 2, 4, 5, 7, 8, 10, 3]
        );
    }

    #[test]
    fn backdrops_open_at_full_size() {
        assert_eq!(
            large(Some("https://image.tmdb.org/t/p/w1280/x.jpg")).as_deref(),
            Some("https://image.tmdb.org/t/p/original/x.jpg")
        );
    }
}

//! Filters on a See all list. Lists TMDB can discover take them as `/discover` parameters (fixed
//! lists such as Popular switch to their discover twin); lists it can't, like Trending, keep the
//! loaded titles the filters allow.

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use super::model::{TitleKind, TitleSummary};
use super::search::Genre;
use crate::errors::{AppError, AppResult};

pub type Params = Vec<(&'static str, String)>;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BrowseSort {
    Popularity,
    Score,
    Newest,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BrowseFilters {
    pub genres: Vec<u32>,
    pub year_from: Option<u16>,
    pub year_to: Option<u16>,
    pub min_rating: Option<f32>,
    pub min_votes: Option<u32>,
    pub language: Option<String>,
    pub min_runtime: Option<u32>,
    pub max_runtime: Option<u32>,
    pub sort: Option<BrowseSort>,
}

/// How a list applies filters, so the page offers only the ones that work.
#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Filtering {
    /// TMDB filters the whole list.
    Discover,
    /// Only release years and score, checked on the titles as they load.
    Loaded,
}

impl BrowseFilters {
    pub fn validate(&self) -> AppResult<()> {
        let language_ok = self.language.as_deref().is_none_or(|l| {
            (2..=3).contains(&l.len()) && l.bytes().all(|b| b.is_ascii_lowercase())
        });
        if self.genres.len() > 10 || !language_ok {
            return Err(AppError::Validation("Those filters aren't valid".into()));
        }
        Ok(())
    }

    pub fn is_empty(&self) -> bool {
        self.genres.is_empty()
            && self.year_from.is_none()
            && self.year_to.is_none()
            && self.min_rating.is_none()
            && self.min_votes.is_none()
            && self.language.is_none()
            && self.min_runtime.is_none()
            && self.max_runtime.is_none()
            && self.sort.is_none()
    }

    /// Whether a loaded title passes the filters a list without discover can check.
    pub fn keeps(&self, item: &TitleSummary) -> bool {
        let years = self.year_from.is_none() && self.year_to.is_none()
            || item.year.is_some_and(|y| {
                self.year_from.is_none_or(|from| y >= from) && self.year_to.is_none_or(|to| y <= to)
            });
        let score = self
            .min_rating
            .is_none_or(|min| item.rating.is_some_and(|r| r >= min));
        years && score
    }
}

fn set(params: &mut Params, name: &'static str, value: String) {
    match params.iter_mut().find(|(k, _)| *k == name) {
        Some(param) => param.1 = value,
        None => params.push((name, value)),
    }
}

fn get<'a>(params: &'a Params, name: &str) -> Option<&'a str> {
    params
        .iter()
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v.as_str())
}

fn day(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

/// The discover twin of a fixed TMDB list: Top rated sorts by score, release lists keep their dates.
fn twin(path: &str, kind: TitleKind, base: &Params, today: NaiveDate) -> Params {
    let top = path.ends_with("/top_rated");
    let votes = match (top, kind) {
        (true, _) => "300",
        (false, TitleKind::Movie) => "100",
        (false, TitleKind::Tv) => "40",
    };
    let sort = if top {
        "vote_average.desc"
    } else {
        "popularity.desc"
    };
    let mut params: Params = vec![
        ("sort_by", sort.to_string()),
        ("include_adult", "false".to_string()),
        ("vote_count.gte", votes.to_string()),
    ];
    if let Some(region) = get(base, "region") {
        params.push(("region", region.to_string()));
    }
    let weeks = |n: u64| today - chrono::Days::new(n * 7);
    if path.ends_with("/now_playing") {
        params.push(("primary_release_date.gte", day(weeks(6))));
        params.push(("primary_release_date.lte", day(today)));
    } else if path.ends_with("/upcoming") {
        params.push((
            "primary_release_date.gte",
            day(today + chrono::Days::new(1)),
        ));
        params.push(("vote_count.gte", "0".to_string()));
    }
    params
}

/// One list of a row with the filters applied: its discover path and parameters, or `None` when it
/// can't match them (a genre its kind doesn't have).
pub fn discover_list(
    path: &'static str,
    kind: TitleKind,
    base: &Params,
    filters: &BrowseFilters,
    genres: &[Genre],
    today: NaiveDate,
) -> Option<(&'static str, Params)> {
    let discover_path = match kind {
        TitleKind::Movie => "/discover/movie",
        TitleKind::Tv => "/discover/tv",
    };
    let mut params = if path.starts_with("/discover/") {
        base.clone()
    } else {
        twin(path, kind, base, today)
    };
    if !filters.genres.is_empty() {
        let has = |id: &u32| {
            genres.is_empty()
                || genres.iter().any(|g| {
                    g.id == *id
                        && match kind {
                            TitleKind::Movie => g.movie,
                            TitleKind::Tv => g.tv,
                        }
                })
        };
        if !filters.genres.iter().all(has) {
            return None;
        }
        // A genre row keeps its own genre; picked ones narrow it.
        let mut all: Vec<String> = get(&params, "with_genres")
            .map(|g| g.split(',').map(str::to_string).collect())
            .unwrap_or_default();
        all.extend(filters.genres.iter().map(u32::to_string));
        all.dedup();
        set(&mut params, "with_genres", all.join(","));
    }
    let date = match kind {
        TitleKind::Movie => "primary_release_date",
        TitleKind::Tv => "first_air_date",
    };
    let (gte, lte) = match kind {
        TitleKind::Movie => ("primary_release_date.gte", "primary_release_date.lte"),
        TitleKind::Tv => ("first_air_date.gte", "first_air_date.lte"),
    };
    if let Some(from) = filters.year_from {
        set(&mut params, gte, format!("{from}-01-01"));
    }
    if let Some(to) = filters.year_to {
        set(&mut params, lte, format!("{to}-12-31"));
    }
    if let Some(min) = filters.min_rating {
        set(&mut params, "vote_average.gte", format!("{min:.1}"));
    }
    if let Some(votes) = filters.min_votes {
        set(&mut params, "vote_count.gte", votes.to_string());
    }
    if let Some(language) = &filters.language {
        set(&mut params, "with_original_language", language.clone());
    }
    if let Some(min) = filters.min_runtime {
        set(&mut params, "with_runtime.gte", min.to_string());
    }
    if let Some(max) = filters.max_runtime {
        set(&mut params, "with_runtime.lte", max.to_string());
    }
    match filters.sort {
        Some(BrowseSort::Popularity) => set(&mut params, "sort_by", "popularity.desc".into()),
        Some(BrowseSort::Score) => {
            set(&mut params, "sort_by", "vote_average.desc".into());
            // A handful of perfect votes would top the list otherwise.
            let votes = get(&params, "vote_count.gte")
                .and_then(|v| v.parse::<u32>().ok())
                .unwrap_or(0);
            set(&mut params, "vote_count.gte", votes.max(200).to_string());
        }
        Some(BrowseSort::Newest) => {
            set(&mut params, "sort_by", format!("{date}.desc"));
            // Announced titles carry placeholder dates years ahead.
            let today = day(today);
            if get(&params, lte).is_none_or(|v| v > today.as_str()) {
                set(&mut params, lte, today);
            }
        }
        None => {}
    }
    Some((discover_path, params))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 1).unwrap()
    }

    fn genre(id: u32, movie: bool, tv: bool) -> Genre {
        Genre {
            id,
            name: id.to_string(),
            movie,
            tv,
        }
    }

    fn value<'a>(params: &'a Params, name: &str) -> Option<&'a str> {
        get(params, name)
    }

    #[test]
    fn fixed_lists_switch_to_discover() {
        let filters = BrowseFilters {
            min_rating: Some(7.0),
            ..BrowseFilters::default()
        };
        let base = vec![("region", "US".to_string())];
        let (path, params) = discover_list(
            "/movie/top_rated",
            TitleKind::Movie,
            &base,
            &filters,
            &[],
            today(),
        )
        .unwrap();
        assert_eq!(path, "/discover/movie");
        assert_eq!(value(&params, "sort_by"), Some("vote_average.desc"));
        assert_eq!(value(&params, "vote_average.gte"), Some("7.0"));
        assert_eq!(value(&params, "region"), Some("US"));
        let (_, upcoming) = discover_list(
            "/movie/upcoming",
            TitleKind::Movie,
            &base,
            &filters,
            &[],
            today(),
        )
        .unwrap();
        assert_eq!(
            value(&upcoming, "primary_release_date.gte"),
            Some("2026-12-02")
        );
    }

    #[test]
    fn genres_narrow_a_genre_row_and_drop_kinds_without_them() {
        let filters = BrowseFilters {
            genres: vec![28],
            ..BrowseFilters::default()
        };
        let genres = [genre(28, true, false), genre(35, true, true)];
        let base = vec![("with_genres", "35".to_string())];
        let (_, params) = discover_list(
            "/discover/movie",
            TitleKind::Movie,
            &base,
            &filters,
            &genres,
            today(),
        )
        .unwrap();
        assert_eq!(value(&params, "with_genres"), Some("35,28"));
        assert!(
            discover_list(
                "/discover/tv",
                TitleKind::Tv,
                &base,
                &filters,
                &genres,
                today()
            )
            .is_none()
        );
    }

    #[test]
    fn dates_sort_and_runtime_use_each_kinds_fields() {
        let filters = BrowseFilters {
            year_from: Some(2010),
            sort: Some(BrowseSort::Newest),
            min_runtime: Some(90),
            max_runtime: Some(150),
            language: Some("ja".into()),
            ..BrowseFilters::default()
        };
        let (_, tv) = discover_list(
            "/tv/popular",
            TitleKind::Tv,
            &vec![],
            &filters,
            &[],
            today(),
        )
        .unwrap();
        assert_eq!(value(&tv, "first_air_date.gte"), Some("2010-01-01"));
        assert_eq!(value(&tv, "first_air_date.lte"), Some("2026-12-01"));
        assert_eq!(value(&tv, "sort_by"), Some("first_air_date.desc"));
        assert_eq!(value(&tv, "with_runtime.gte"), Some("90"));
        assert_eq!(value(&tv, "with_original_language"), Some("ja"));
        let score = BrowseFilters {
            sort: Some(BrowseSort::Score),
            ..BrowseFilters::default()
        };
        let (_, movie) = discover_list(
            "/movie/popular",
            TitleKind::Movie,
            &vec![],
            &score,
            &[],
            today(),
        )
        .unwrap();
        assert_eq!(value(&movie, "vote_count.gte"), Some("200"));
    }

    #[test]
    fn loaded_lists_keep_years_and_score() {
        let item = |year: Option<u16>, rating: Option<f32>| TitleSummary {
            id: "m1".into(),
            kind: TitleKind::Movie,
            tmdb: 1,
            title: String::new(),
            original_title: String::new(),
            year,
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating,
        };
        let filters = BrowseFilters {
            year_from: Some(2010),
            year_to: Some(2019),
            min_rating: Some(7.0),
            ..BrowseFilters::default()
        };
        assert!(filters.keeps(&item(Some(2015), Some(7.5))));
        assert!(!filters.keeps(&item(Some(2021), Some(8.0))));
        assert!(!filters.keeps(&item(None, Some(8.0))));
        assert!(!filters.keeps(&item(Some(2015), Some(6.0))));
        assert!(BrowseFilters::default().keeps(&item(None, None)));
    }

    #[test]
    fn rejects_bad_languages() {
        let bad = BrowseFilters {
            language: Some("en&x=1".into()),
            ..BrowseFilters::default()
        };
        assert!(bad.validate().is_err());
        assert!(BrowseFilters::default().validate().is_ok());
    }
}

//! Movies & TV search: suggestions while typing (titles and people from TMDB) and the Search
//! page's results with filters. Anime results come from `AniList`, matched to TMDB like its rows.

use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::anilist::{ENDPOINT, Media, graphql, reference};
use super::catalog::match_title;
use super::model::{TitleKind, TitleSummary, image, raw::ListItem};
use super::tmdb::Tmdb;
use crate::errors::AppResult;

const SUGGESTED_TITLES: usize = 6;
const SUGGESTED_PEOPLE: usize = 3;
const KNOWN_FOR_NAMES: usize = 2;
const MAX_PAGE: u32 = 500;
const ANIME_PER_PAGE: u32 = 20;
const ANIME_CACHE_SECS: i64 = 3_600;
const MATCHES_AT_ONCE: usize = 6;

/// What a search looks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SearchKind {
    #[default]
    All,
    Movie,
    Tv,
    Anime,
    People,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchFilters {
    pub kind: SearchKind,
    /// TMDB genre ids; a title matches when it has any of them.
    pub genres: Vec<u32>,
    pub year_from: Option<u16>,
    pub year_to: Option<u16>,
    /// 0–10, TMDB's scale (`AniList`'s score is divided by ten).
    pub min_rating: Option<f32>,
    /// ISO 639-1, the original language.
    pub language: Option<String>,
    /// Titles at least this many people rated (TMDB).
    pub min_votes: Option<u32>,
    /// `AniList` formats (`TV`, `MOVIE`, `OVA`, `ONA`, `SPECIAL`, `TV_SHORT`); any of them matches.
    pub formats: Vec<String>,
    /// `AniList` status: `RELEASING`, `FINISHED`, `NOT_YET_RELEASED`.
    pub status: Option<String>,
    /// `AniList` season: `WINTER`, `SPRING`, `SUMMER`, `FALL`, with `season_year`.
    pub season: Option<String>,
    pub season_year: Option<u16>,
    /// `AniList` genres by name; any of them matches.
    pub anime_genres: Vec<String>,
    /// `relevance`, `popularity`, `score` or `newest`; anime sorts on `AniList`'s side.
    pub sort: Option<String>,
}

/// `AniList`'s enum words are capitals and underscores; anything else is dropped, never sent.
fn enum_word(value: &str) -> Option<String> {
    (!value.is_empty()
        && value.len() <= 24
        && value.bytes().all(|b| b.is_ascii_uppercase() || b == b'_'))
    .then(|| value.to_string())
}

/// Genre names are words, spaces and hyphens.
fn genre_word(value: &str) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()
        && value.len() <= 32
        && value
            .chars()
            .all(|c| c.is_alphanumeric() || c == ' ' || c == '-'))
    .then(|| value.to_string())
}

fn anime_sort(sort: Option<&str>) -> &'static str {
    match sort {
        Some("popularity") => "POPULARITY_DESC",
        Some("score") => "SCORE_DESC",
        Some("newest") => "START_DATE_DESC",
        _ => "SEARCH_MATCH",
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersonSummary {
    pub id: u64,
    pub name: String,
    pub department: String,
    pub profile: Option<String>,
    /// A couple of the titles they are known for, by name.
    pub known_for: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    pub titles: Vec<TitleSummary>,
    pub people: Vec<PersonSummary>,
    pub page: u32,
    pub total_pages: u32,
}

#[derive(Deserialize)]
struct Hit {
    #[serde(flatten)]
    item: ListItem,
    #[serde(default)]
    genre_ids: Vec<u32>,
    #[serde(default)]
    original_language: String,
    #[serde(default)]
    known_for_department: String,
    profile_path: Option<String>,
    #[serde(default)]
    known_for: Vec<ListItem>,
    #[serde(default)]
    vote_count: u32,
}

#[derive(Deserialize)]
struct HitPage {
    #[serde(default)]
    results: Vec<Hit>,
    #[serde(default)]
    page: u32,
    #[serde(default)]
    total_pages: u32,
}

impl Hit {
    /// `only_people` is for `/search/person`, which leaves the type out.
    fn person(&self, only_people: bool) -> Option<PersonSummary> {
        if !only_people && self.item.media_type.as_deref() != Some("person") {
            return None;
        }
        let name = self.item.name.as_deref()?.trim();
        (!name.is_empty()).then(|| PersonSummary {
            id: self.item.id,
            name: name.to_string(),
            department: self.known_for_department.clone(),
            profile: image(self.profile_path.as_deref(), "w185"),
            known_for: self
                .known_for
                .iter()
                .filter_map(|k| k.title.clone().or_else(|| k.name.clone()))
                .take(KNOWN_FOR_NAMES)
                .collect(),
        })
    }

    fn year(&self) -> Option<u16> {
        self.item
            .release_date
            .as_deref()
            .or(self.item.first_air_date.as_deref())
            .and_then(|d| d.get(..4))
            .and_then(|y| y.parse().ok())
    }

    fn passes(&self, filters: &SearchFilters) -> bool {
        let year = self.year();
        (filters.genres.is_empty() || self.genre_ids.iter().any(|g| filters.genres.contains(g)))
            && filters
                .year_from
                .is_none_or(|from| year.is_some_and(|y| y >= from))
            && filters
                .year_to
                .is_none_or(|to| year.is_some_and(|y| y <= to))
            && filters
                .min_rating
                .is_none_or(|min| self.item.vote_average.is_some_and(|r| r >= min))
            && filters
                .language
                .as_deref()
                .is_none_or(|l| self.original_language == l)
            && filters.min_votes.is_none_or(|min| self.vote_count >= min)
    }
}

async fn hits(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    path: &str,
    query: &str,
    page: u32,
) -> AppResult<HitPage> {
    let params = [
        ("query", query.trim().to_string()),
        ("page", page.clamp(1, MAX_PAGE).to_string()),
        ("include_adult", "false".into()),
    ];
    Ok(serde_json::from_str(
        &tmdb.search_json(pool, path, &params).await?,
    )?)
}

/// Titles and people while typing, from TMDB's first page.
pub async fn suggest(tmdb: &Tmdb, pool: &SqlitePool, query: &str) -> AppResult<SearchResults> {
    let page = hits(tmdb, pool, "/search/multi", query, 1).await?;
    Ok(SearchResults {
        titles: page
            .results
            .iter()
            .filter_map(|h| h.item.summary(None))
            .take(SUGGESTED_TITLES)
            .collect(),
        people: page
            .results
            .iter()
            .filter_map(|h| h.person(false))
            .take(SUGGESTED_PEOPLE)
            .collect(),
        page: 1,
        total_pages: 1,
    })
}

fn anime_query() -> String {
    "query ($search: String, $page: Int, $perPage: Int, $from: FuzzyDateInt, $to: FuzzyDateInt, $score: Int, $formats: [MediaFormat], $status: MediaStatus, $season: MediaSeason, $seasonYear: Int, $genres: [String], $sort: [MediaSort]) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } media(search: $search, type: ANIME, isAdult: false, startDate_greater: $from, startDate_lesser: $to, averageScore_greater: $score, format_in: $formats, status: $status, season: $season, seasonYear: $seasonYear, genre_in: $genres, sort: $sort) { id format seasonYear startDate { year } title { romaji english native } synonyms } } }".to_string()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageInfo {
    #[serde(default)]
    has_next_page: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnimePage {
    page_info: Option<PageInfo>,
    #[serde(default)]
    media: Vec<Media>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct AnimeData {
    page: Option<AnimePage>,
}

#[derive(Deserialize)]
struct AnimeReply {
    data: Option<AnimeData>,
}

/// `AniList`'s dates are `YYYYMMDD` numbers; a year range covers whole years.
fn fuzzy(year: Option<u16>, end: bool) -> Option<u32> {
    year.map(|y| u32::from(y) * 10_000 + if end { 1_231 } else { 101 })
}

async fn anime(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    query: &str,
    filters: &SearchFilters,
    page: u32,
) -> AppResult<SearchResults> {
    // `_greater`/`_lesser` are exclusive, so the range is widened by a day.
    let from = fuzzy(filters.year_from, false).map(|d| d - 1);
    let to = fuzzy(filters.year_to, true).map(|d| d + 1);
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let score = filters
        .min_rating
        .map(|r| ((r * 10.0).round() as u32).saturating_sub(1));
    let page = page.clamp(1, MAX_PAGE);
    let formats: Vec<String> = filters
        .formats
        .iter()
        .filter_map(|f| enum_word(f))
        .collect();
    let genres: Vec<String> = filters
        .anime_genres
        .iter()
        .filter_map(|g| genre_word(g))
        .collect();
    let status = filters.status.as_deref().and_then(enum_word);
    let season = filters.season.as_deref().and_then(enum_word);
    let sort = anime_sort(filters.sort.as_deref());
    // An empty search would ask for nothing; AniList then lists by the filters alone.
    let search = Some(query.trim()).filter(|q| !q.is_empty());
    // AniList refuses an explicit null for some filters, so only the ones set are sent.
    let mut variables = serde_json::Map::new();
    let mut put = |name: &str, value: serde_json::Value| {
        if !value.is_null() {
            variables.insert(name.to_string(), value);
        }
    };
    put("search", serde_json::json!(search));
    put("page", serde_json::json!(page));
    put("perPage", serde_json::json!(ANIME_PER_PAGE));
    put("from", serde_json::json!(from));
    put("to", serde_json::json!(to));
    put("score", serde_json::json!(score));
    put(
        "formats",
        serde_json::json!((!formats.is_empty()).then_some(&formats)),
    );
    put("status", serde_json::json!(status));
    put("season", serde_json::json!(season));
    put("seasonYear", serde_json::json!(filters.season_year));
    put(
        "genres",
        serde_json::json!((!genres.is_empty()).then_some(&genres)),
    );
    put("sort", serde_json::json!([sort]));
    let variables = serde_json::Value::Object(variables);
    let key = format!("{ENDPOINT}#search/{variables}");
    let body = serde_json::json!({ "query": anime_query(), "variables": variables });
    let text = graphql(pool, &key, ANIME_CACHE_SECS, &body).await?;
    let found = serde_json::from_str::<AnimeReply>(&text)?
        .data
        .and_then(|d| d.page);
    let more = found
        .as_ref()
        .and_then(|p| p.page_info.as_ref())
        .is_some_and(|i| i.has_next_page);
    let media = found.map(|p| p.media).unwrap_or_default();
    let matched: Vec<TitleSummary> = futures_util::stream::iter(media)
        .map(|entry| async move { match_title(tmdb, pool, &reference(&entry)).await })
        .buffered(MATCHES_AT_ONCE)
        .filter_map(|found| async move { found })
        .collect()
        .await;
    let mut seen = std::collections::HashSet::new();
    Ok(SearchResults {
        titles: matched
            .into_iter()
            .filter(|t| seen.insert(t.id.clone()))
            .collect(),
        people: Vec::new(),
        page,
        total_pages: if more { page + 1 } else { page },
    })
}

/// A page of results for the Search page. Filters narrow TMDB's own results, so a page can hold
/// fewer than TMDB's twenty.
pub async fn search(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    query: &str,
    filters: &SearchFilters,
    page: u32,
) -> AppResult<SearchResults> {
    let path = match filters.kind {
        SearchKind::Anime => return anime(tmdb, pool, query, filters, page).await,
        SearchKind::All => "/search/multi",
        SearchKind::Movie => "/search/movie",
        SearchKind::Tv => "/search/tv",
        SearchKind::People => "/search/person",
    };
    let found = hits(tmdb, pool, path, query, page).await?;
    let kind = match filters.kind {
        SearchKind::Movie => Some(TitleKind::Movie),
        SearchKind::Tv => Some(TitleKind::Tv),
        _ => None,
    };
    let people = match filters.kind {
        SearchKind::People => found
            .results
            .iter()
            .filter_map(|h| h.person(true))
            .collect(),
        SearchKind::All => found
            .results
            .iter()
            .filter_map(|h| h.person(false))
            .collect(),
        _ => Vec::new(),
    };
    let titles = if filters.kind == SearchKind::People {
        Vec::new()
    } else {
        found
            .results
            .iter()
            .filter(|h| h.passes(filters))
            .filter_map(|h| h.item.summary(kind))
            .collect()
    };
    Ok(SearchResults {
        titles,
        people,
        page: found.page.max(1),
        total_pages: found.total_pages.min(MAX_PAGE),
    })
}

#[derive(Debug, Clone, Deserialize)]
struct RawGenre {
    id: u32,
    #[serde(default)]
    name: String,
}

#[derive(Deserialize)]
struct Genres {
    #[serde(default)]
    genres: Vec<RawGenre>,
}

/// A genre and the kinds of title TMDB files under it (some, like Action, differ by kind).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Genre {
    pub id: u32,
    pub name: String,
    pub movie: bool,
    pub tv: bool,
}

fn merge_genres(movie: Vec<RawGenre>, tv: Vec<RawGenre>) -> Vec<Genre> {
    let mut all: Vec<Genre> = Vec::new();
    for (list, is_movie) in [(movie, true), (tv, false)] {
        for genre in list {
            if genre.name.trim().is_empty() {
                continue;
            }
            if let Some(known) = all.iter_mut().find(|g| g.id == genre.id) {
                known.movie |= is_movie;
                known.tv |= !is_movie;
            } else {
                all.push(Genre {
                    id: genre.id,
                    name: genre.name,
                    movie: is_movie,
                    tv: !is_movie,
                });
            }
        }
    }
    all.sort_by(|a, b| a.name.cmp(&b.name));
    all
}

/// Movie and show genres in the viewer's language.
pub async fn genres(tmdb: &Tmdb, pool: &SqlitePool) -> AppResult<Vec<Genre>> {
    let read = |body: String| -> AppResult<Vec<RawGenre>> {
        Ok(serde_json::from_str::<Genres>(&body)?.genres)
    };
    let movie = read(tmdb.details_json(pool, "/genre/movie/list").await?)?;
    let tv = read(tmdb.details_json(pool, "/genre/tv/list").await?)?;
    Ok(merge_genres(movie, tv))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(json: serde_json::Value) -> Hit {
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn filters_narrow_by_genre_years_rating_and_language() {
        let dune = hit(serde_json::json!({
            "id": 438_631, "media_type": "movie", "title": "Dune", "release_date": "2021-09-15",
            "genre_ids": [878, 12], "vote_average": 7.8, "original_language": "en"
        }));
        let pass = |f: SearchFilters| dune.passes(&f);
        assert!(pass(SearchFilters::default()));
        assert!(pass(SearchFilters {
            genres: vec![878, 18],
            year_from: Some(2015),
            year_to: Some(2025),
            min_rating: Some(7.5),
            language: Some("en".into()),
            ..SearchFilters::default()
        }));
        assert!(!pass(SearchFilters {
            genres: vec![18],
            ..SearchFilters::default()
        }));
        assert!(!pass(SearchFilters {
            year_to: Some(2020),
            ..SearchFilters::default()
        }));
        assert!(!pass(SearchFilters {
            min_rating: Some(8.0),
            ..SearchFilters::default()
        }));
        assert!(!pass(SearchFilters {
            language: Some("ja".into()),
            ..SearchFilters::default()
        }));
    }

    #[test]
    fn people_carry_what_they_are_known_for() {
        let person = hit(serde_json::json!({
            "id": 137_427, "media_type": "person", "name": "Denis Villeneuve", "known_for_department": "Directing",
            "profile_path": "/p.jpg", "known_for": [{"id": 1, "title": "Dune"}, {"id": 2, "title": "Arrival"}, {"id": 3, "title": "Sicario"}]
        }))
        .person(false)
        .unwrap();
        assert_eq!(person.known_for, ["Dune", "Arrival"]);
        assert_eq!(
            person.profile.as_deref(),
            Some("https://image.tmdb.org/t/p/w185/p.jpg")
        );
        assert!(
            hit(serde_json::json!({"id": 1, "media_type": "movie", "title": "Dune"}))
                .person(false)
                .is_none()
        );
    }

    #[test]
    fn genres_say_which_kinds_use_them() {
        let g = |id, name: &str| RawGenre {
            id,
            name: name.into(),
        };
        let merged = merge_genres(
            vec![g(18, "Drama"), g(28, "Action")],
            vec![g(18, "Drama"), g(10759, "Action & Adventure")],
        );
        assert_eq!(
            merged
                .iter()
                .map(|x| (x.name.as_str(), x.movie, x.tv))
                .collect::<Vec<_>>(),
            [
                ("Action", true, false),
                ("Action & Adventure", false, true),
                ("Drama", true, true)
            ]
        );
    }

    #[test]
    fn only_anilist_words_reach_the_query() {
        assert_eq!(enum_word("TV_SHORT").as_deref(), Some("TV_SHORT"));
        assert_eq!(enum_word("tv) { x"), None);
        assert_eq!(
            genre_word("Slice of Life").as_deref(),
            Some("Slice of Life")
        );
        assert_eq!(genre_word("\"}"), None);
        assert_eq!(anime_sort(Some("score")), "SCORE_DESC");
        assert_eq!(anime_sort(None), "SEARCH_MATCH");
    }

    #[test]
    fn anime_year_ranges_cover_whole_years() {
        assert_eq!(fuzzy(Some(2023), false), Some(20_230_101));
        assert_eq!(fuzzy(Some(2023), true), Some(20_231_231));
        assert_eq!(fuzzy(None, true), None);
    }
}

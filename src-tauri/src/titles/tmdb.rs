//! TMDB's v3 API: browse, search, details and seasons, cached in `titles_cache` and revalidated
//! with `ETag`s. The read token is built in (`TMDB_READ_TOKEN`) and the user can replace it.

use std::sync::RwLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::content_filter;
use super::model::{MovieDetails, Season, ShowDetails, TitleKind, TitleSummary, raw};
use crate::api::innertube::core::locale;
use crate::db::titles as store;
use crate::errors::{AppError, AppResult};

pub const TOKEN_SETTING: &str = "titles_tmdb_token";
const API_BASE: &str = "https://api.themoviedb.org/3";
const LIST_TTL: Duration = Duration::from_hours(6);
const DETAILS_TTL: Duration = Duration::from_hours(24);
const SEARCH_TTL: Duration = Duration::from_secs(3600);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);

static USER_TOKEN: RwLock<Option<String>> = RwLock::new(None);

/// The user's own token from settings; empty means the built-in one.
pub fn apply_setting(key: &str, value: Option<&str>) -> bool {
    if key != TOKEN_SETTING {
        return false;
    }
    let token = value
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string);
    *USER_TOKEN
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = token;
    true
}

fn current_token() -> Option<String> {
    USER_TOKEN
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
        .or_else(|| option_env!("TMDB_READ_TOKEN").map(str::to_string))
        .filter(|t| !t.trim().is_empty())
}

pub fn has_token() -> bool {
    current_token().is_some()
}

/// One of a country's movie ratings, as TMDB lists them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Certification {
    pub certification: String,
    #[serde(default)]
    pub meaning: String,
    #[serde(default)]
    pub order: i32,
}

/// A country's movie ratings from `/certification/movie/list`, youngest first; only the ones whose
/// age is known, since a limit like "NR" couldn't be compared with a show's rating.
fn certifications_for(body: &str, country: &str) -> AppResult<Vec<Certification>> {
    #[derive(Deserialize)]
    struct List {
        #[serde(default)]
        certifications: std::collections::HashMap<String, Vec<Certification>>,
    }
    let mut list = serde_json::from_str::<List>(body)?
        .certifications
        .remove(country)
        .unwrap_or_default();
    list.retain(|c| content_filter::rating_age(&c.certification).is_some());
    list.sort_by_key(|c| c.order);
    Ok(list)
}

#[derive(Clone)]
pub struct Tmdb {
    base: String,
    token: Option<String>,
    language: String,
    region: String,
    /// Adult titles in lists and searches (`include_adult`).
    adult: bool,
    /// The highest movie rating in the content country, for TMDB's discover lists.
    max_rating: Option<String>,
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
}

impl Tmdb {
    pub fn from_settings() -> Self {
        Self {
            base: API_BASE.to_string(),
            token: current_token(),
            language: locale::content_language(),
            region: locale::content_country(),
            adult: content_filter::show_adult(),
            max_rating: content_filter::max_rating(),
        }
    }

    #[cfg(test)]
    pub(crate) fn for_tests(base: String, token: Option<&str>) -> Self {
        Self {
            base,
            token: token.map(str::to_string),
            language: "en".into(),
            region: "US".into(),
            adult: false,
            max_rating: None,
        }
    }

    /// The JSON for `path`, from the cache while it is fresh and from TMDB otherwise. A stale copy
    /// still answers when TMDB can't be reached.
    async fn get(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
        ttl: Duration,
    ) -> AppResult<String> {
        let token = self
            .token
            .as_deref()
            .ok_or_else(|| AppError::TitlesKeyMissing("This build has no TMDB key".into()))?;
        let mut query: Vec<(&str, String)> = params.to_vec();
        self.filter_params(path, &mut query);
        // An image list asked with a language holds only that language's images.
        if !path.ends_with("/images") {
            query.push(("language", self.language.clone()));
        }
        query.sort();
        let key = reqwest::Url::parse_with_params(&format!("{}{path}", self.base), &query)
            .map_err(|e| AppError::Internal(format!("TMDB URL: {e}")))?;
        let cache_key = key.to_string();
        let cached = store::cache_get(pool, &cache_key).await?;
        let now = now_secs();
        let ttl_secs = i64::try_from(ttl.as_secs()).unwrap_or(i64::MAX);
        if let Some(hit) = cached
            .as_ref()
            .filter(|hit| now.saturating_sub(hit.fetched_at) < ttl_secs)
        {
            return Ok(hit.body.clone());
        }

        // A v3 API key (32 hex characters) goes in the query; a read token is a bearer token.
        let api_key = token.len() == 32 && token.chars().all(|c| c.is_ascii_hexdigit());
        let mut url = key.clone();
        if api_key {
            url.query_pairs_mut().append_pair("api_key", token);
        }
        let mut request = crate::api::http::shared_client()
            .get(url)
            .timeout(REQUEST_TIMEOUT)
            .header(reqwest::header::ACCEPT, "application/json");
        if !api_key {
            request = request.bearer_auth(token);
        }
        if let Some(etag) = cached.as_ref().and_then(|hit| hit.etag.as_deref()) {
            request = request.header(reqwest::header::IF_NONE_MATCH, etag);
        }
        let response = match request.send().await {
            Ok(response) => response,
            Err(error) => {
                return cached
                    .map(|hit| hit.body)
                    .ok_or_else(|| AppError::Network(format!("TMDB: {}", error.without_url())));
            }
        };
        let status = response.status().as_u16();
        if status == 304
            && let Some(hit) = cached
        {
            store::cache_touch(pool, &cache_key, now).await?;
            return Ok(hit.body);
        }
        let etag = response
            .headers()
            .get(reqwest::header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        match status {
            200..=299 => {
                let body = response
                    .text()
                    .await
                    .map_err(|e| AppError::Network(format!("TMDB: {}", e.without_url())))?;
                store::cache_put(pool, &cache_key, &body, etag.as_deref(), now).await?;
                Ok(body)
            }
            401 => Err(AppError::TitlesKeyRejected("TMDB refused the key".into())),
            404 => Err(AppError::ContentNotAvailable(
                "TMDB has no such title".into(),
            )),
            429 => Err(AppError::RateLimited(
                "TMDB is rate limiting requests".into(),
            )),
            _ => cached
                .map(|hit| hit.body)
                .ok_or_else(|| AppError::Network(format!("TMDB answered {status}"))),
        }
    }

    async fn list(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
        kind: Option<TitleKind>,
        ttl: Duration,
    ) -> AppResult<(Vec<TitleSummary>, u32, u32)> {
        let page: raw::ListPage = serde_json::from_str(&self.get(pool, path, params, ttl).await?)?;
        let items = page
            .results
            .iter()
            .filter_map(|item| item.summary(kind))
            .collect();
        Ok((items, page.page.max(1), page.total_pages))
    }

    /// A page of a TMDB list, kept as long as the browse rows are.
    pub(super) async fn list_page(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
        kind: Option<TitleKind>,
    ) -> AppResult<(Vec<TitleSummary>, u32, u32)> {
        self.list(pool, path, params, kind, LIST_TTL).await
    }

    /// How many titles a TMDB list holds in all, kept as long as the browse rows are.
    pub(super) async fn list_total(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
    ) -> AppResult<u32> {
        let page: raw::ListPage =
            serde_json::from_str(&self.get(pool, path, params, LIST_TTL).await?)?;
        Ok(page.total_results)
    }

    /// A page of a TMDB list of one kind, with each entry's release or first air date, kept as
    /// long as the browse rows are; also the number of pages.
    pub(super) async fn dated_page(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
        kind: TitleKind,
    ) -> AppResult<(Vec<(TitleSummary, Option<String>)>, u32)> {
        let body = self.get(pool, path, params, LIST_TTL).await?;
        let page: raw::ListPage = serde_json::from_str(&body)?;
        let items = page
            .results
            .iter()
            .filter_map(|item| {
                let date = match kind {
                    TitleKind::Movie => item.release_date.clone(),
                    TitleKind::Tv => item.first_air_date.clone(),
                };
                Some((item.summary(Some(kind))?, date))
            })
            .collect();
        Ok((items, page.total_pages))
    }

    /// The content country, which streaming availability and release lists depend on.
    /// The content filters (Q8) on every list and search: adult titles in or out, and the movie
    /// rating limit, which TMDB applies by the content country's own order of ratings.
    fn filter_params(&self, path: &str, query: &mut Vec<(&str, String)>) {
        if path.starts_with("/discover/") || path.starts_with("/search/") {
            query.retain(|(name, _)| *name != "include_adult");
            query.push(("include_adult", self.adult.to_string()));
        }
        if let Some(max) = self
            .max_rating
            .as_ref()
            .filter(|_| path == "/discover/movie")
        {
            query.push(("certification_country", self.region.clone()));
            query.push(("certification.lte", max.clone()));
        }
    }

    pub(super) fn region(&self) -> &str {
        &self.region
    }

    /// A title by its id in another catalog (`source` is `imdb_id` or `tvdb_id`).
    pub async fn find(
        &self,
        pool: &SqlitePool,
        source: &str,
        id: &str,
    ) -> AppResult<Option<TitleSummary>> {
        let body = self
            .get(
                pool,
                &format!("/find/{id}"),
                &[("external_source", source.to_string())],
                DETAILS_TTL,
            )
            .await?;
        let found: raw::Found = serde_json::from_str(&body)?;
        Ok(found
            .tv_results
            .iter()
            .find_map(|item| item.summary(Some(TitleKind::Tv)))
            .or_else(|| {
                found
                    .movie_results
                    .iter()
                    .find_map(|item| item.summary(Some(TitleKind::Movie)))
            }))
    }

    /// An episode by its `IMDb` id: its show, season and number.
    pub async fn find_episode(
        &self,
        pool: &SqlitePool,
        imdb: &str,
    ) -> AppResult<Option<(u64, u32, u32)>> {
        let body = self
            .get(
                pool,
                &format!("/find/{imdb}"),
                &[("external_source", "imdb_id".to_string())],
                DETAILS_TTL,
            )
            .await?;
        let found: raw::Found = serde_json::from_str(&body)?;
        Ok(found
            .tv_episode_results
            .first()
            .filter(|e| e.episode_number > 0)
            .map(|e| (e.show_id, e.season_number, e.episode_number)))
    }

    /// Movies or shows only, first page, optionally of one year.
    pub async fn search_kind(
        &self,
        pool: &SqlitePool,
        query: &str,
        kind: TitleKind,
        year: Option<u16>,
    ) -> AppResult<Vec<TitleSummary>> {
        let mut params = vec![("query", query.trim().to_string())];
        let (path, year_param) = match kind {
            TitleKind::Movie => ("/search/movie", "year"),
            TitleKind::Tv => ("/search/tv", "first_air_date_year"),
        };
        if let Some(year) = year {
            params.push((year_param, year.to_string()));
        }
        let (items, ..) = self
            .list(pool, path, &params, Some(kind), SEARCH_TTL)
            .await?;
        Ok(items)
    }

    async fn details(
        &self,
        pool: &SqlitePool,
        path: &str,
        append: &str,
    ) -> AppResult<raw::Details> {
        let lang = super::extras::base_language(&self.language);
        let params = [
            (
                "append_to_response",
                format!(
                    "external_ids,alternative_titles,translations,recommendations,similar,images,videos,keywords,watch/providers,{append}"
                ),
            ),
            // Appended images and videos follow `language` unless these widen them.
            ("include_image_language", format!("{lang},en,null")),
            ("include_video_language", format!("{lang},en")),
        ];
        Ok(serde_json::from_str(
            &self.get(pool, path, &params, DETAILS_TTL).await?,
        )?)
    }

    /// A title's details as TMDB sent them, through the same cache entry as `movie` and `show`.
    pub(super) async fn raw_details(
        &self,
        pool: &SqlitePool,
        kind: TitleKind,
        tmdb: u64,
    ) -> AppResult<raw::Details> {
        match kind {
            TitleKind::Movie => {
                self.details(pool, &format!("/movie/{tmdb}"), "credits,release_dates")
                    .await
            }
            TitleKind::Tv => {
                self.details(
                    pool,
                    &format!("/tv/{tmdb}"),
                    "aggregate_credits,content_ratings",
                )
                .await
            }
        }
    }

    pub async fn movie(&self, pool: &SqlitePool, tmdb: u64) -> AppResult<MovieDetails> {
        self.raw_details(pool, TitleKind::Movie, tmdb)
            .await?
            .movie(&self.language, &self.region)
            .ok_or_else(|| AppError::ContentNotAvailable("TMDB returned no movie".into()))
    }

    pub async fn show(&self, pool: &SqlitePool, tmdb: u64) -> AppResult<ShowDetails> {
        self.raw_details(pool, TitleKind::Tv, tmdb)
            .await?
            .show(&self.language, &self.region)
            .ok_or_else(|| AppError::ContentNotAvailable("TMDB returned no show".into()))
    }

    /// A search answer, kept an hour, for callers that read their own shape.
    pub(super) async fn search_json(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
    ) -> AppResult<String> {
        self.get(pool, path, params, SEARCH_TTL).await
    }

    /// A TMDB answer kept as long as details are, for callers that read their own shape.
    pub async fn certifications(&self, pool: &SqlitePool) -> AppResult<Vec<Certification>> {
        let body = self
            .get(pool, "/certification/movie/list", &[], DETAILS_TTL)
            .await?;
        certifications_for(&body, &self.region)
    }

    /// Like `details_json`, with query parameters.
    pub(super) async fn details_json_with(
        &self,
        pool: &SqlitePool,
        path: &str,
        params: &[(&str, String)],
    ) -> AppResult<String> {
        self.get(pool, path, params, DETAILS_TTL).await
    }

    pub(super) async fn details_json(&self, pool: &SqlitePool, path: &str) -> AppResult<String> {
        self.get(pool, path, &[], DETAILS_TTL).await
    }

    /// Every image of a movie or show, in all languages.
    pub async fn images(&self, pool: &SqlitePool, kind: TitleKind, tmdb: u64) -> AppResult<String> {
        self.get(
            pool,
            &format!("/{}/{tmdb}/images", kind.as_str()),
            &[],
            DETAILS_TTL,
        )
        .await
    }

    /// Several seasons of a show in one request (TMDB appends at most 20), keyed `season/<n>`.
    pub(super) async fn seasons_appended(
        &self,
        pool: &SqlitePool,
        tmdb: u64,
        seasons: &[u32],
    ) -> AppResult<String> {
        let append = seasons
            .iter()
            .map(|n| format!("season/{n}"))
            .collect::<Vec<_>>()
            .join(",");
        self.get(
            pool,
            &format!("/tv/{tmdb}"),
            &[("append_to_response", append)],
            DETAILS_TTL,
        )
        .await
    }

    pub async fn season(&self, pool: &SqlitePool, tmdb: u64, season: u32) -> AppResult<Season> {
        let body = self
            .get(
                pool,
                &format!("/tv/{tmdb}/season/{season}"),
                &[],
                DETAILS_TTL,
            )
            .await?;
        Ok(serde_json::from_str::<raw::SeasonDetails>(&body)?.season(tmdb))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{header, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    #[test]
    fn a_countrys_ratings_come_youngest_first() {
        let body = r#"{"certifications": {"GB": [
            {"certification": "18", "meaning": "Adults", "order": 6},
            {"certification": "U", "meaning": "All", "order": 1},
            {"certification": "", "order": 0},
            {"certification": "NR", "order": 0},
            {"certification": "12A", "meaning": "12 and over", "order": 3}
        ], "US": [{"certification": "G", "order": 1}]}}"#;
        let names: Vec<String> = certifications_for(body, "GB")
            .unwrap()
            .into_iter()
            .map(|c| c.certification)
            .collect();
        assert_eq!(names, ["U", "12A", "18"]);
        assert!(certifications_for(body, "FR").unwrap().is_empty());
    }

    #[test]
    fn lists_and_searches_carry_the_content_filters() {
        let mut tmdb = Tmdb::for_tests(String::new(), None);
        tmdb.adult = true;
        tmdb.max_rating = Some("15".into());
        let mut movies = vec![("include_adult", "false".to_string())];
        tmdb.filter_params("/discover/movie", &mut movies);
        assert_eq!(
            movies,
            [
                ("include_adult", "true".to_string()),
                ("certification_country", "US".to_string()),
                ("certification.lte", "15".to_string())
            ]
        );
        let mut shows = Vec::new();
        tmdb.filter_params("/discover/tv", &mut shows);
        assert_eq!(shows, [("include_adult", "true".to_string())]);
        let mut details = Vec::new();
        tmdb.filter_params("/movie/603", &mut details);
        assert!(details.is_empty());
    }

    #[tokio::test]
    async fn requests_are_authorised_cached_and_revalidated() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/movie/603"))
            .and(header("authorization", "Bearer tok"))
            .and(query_param("language", "en"))
            .respond_with(
                ResponseTemplate::new(200)
                    .insert_header("etag", "\"v1\"")
                    .set_body_string(
                        r#"{"id":603,"title":"The Matrix","external_ids":{"imdb_id":"tt0133093"}}"#,
                    ),
            )
            .expect(1)
            .mount(&server)
            .await;
        let pool = pool().await;
        let tmdb = Tmdb::for_tests(server.uri(), Some("tok"));
        let first = tmdb.movie(&pool, 603).await.unwrap();
        assert_eq!(first.imdb.as_deref(), Some("tt0133093"));
        // Fresh in the cache: no second request (the mock expects exactly one).
        assert_eq!(
            tmdb.movie(&pool, 603).await.unwrap().summary.title,
            "The Matrix"
        );

        // Once stale, the ETag goes along and a 304 keeps the cached body.
        sqlx::query("UPDATE titles_cache SET fetched_at = 0")
            .execute(&pool)
            .await
            .unwrap();
        server.reset().await;
        Mock::given(method("GET"))
            .and(path("/movie/603"))
            .and(header("if-none-match", "\"v1\""))
            .respond_with(ResponseTemplate::new(304))
            .expect(1)
            .mount(&server)
            .await;
        assert_eq!(
            tmdb.movie(&pool, 603).await.unwrap().summary.id,
            "title:m603"
        );
    }

    #[tokio::test]
    async fn missing_and_rejected_keys_have_their_own_kinds() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(401))
            .mount(&server)
            .await;
        let pool = pool().await;
        let none = Tmdb::for_tests(server.uri(), None)
            .search_json(&pool, "/search/multi", &[("query", "x".into())])
            .await
            .unwrap_err();
        assert_eq!(none.kind(), "titlesKeyMissing");
        let bad = Tmdb::for_tests(server.uri(), Some("nope"))
            .search_json(&pool, "/search/multi", &[("query", "x".into())])
            .await
            .unwrap_err();
        assert_eq!(bad.kind(), "titlesKeyRejected");
    }

    #[tokio::test]
    async fn v3_api_keys_go_in_the_query_but_not_the_cache_key() {
        let server = MockServer::start().await;
        let key = "0123456789abcdef0123456789abcdef";
        Mock::given(method("GET"))
            .and(path("/tv/1/season/1"))
            .and(query_param("api_key", key))
            .respond_with(ResponseTemplate::new(200).set_body_string(
                r#"{"season_number":1,"episodes":[{"episode_number":1,"name":"Pilot"}]}"#,
            ))
            .mount(&server)
            .await;
        let pool = pool().await;
        let season = Tmdb::for_tests(server.uri(), Some(key))
            .season(&pool, 1, 1)
            .await
            .unwrap();
        assert_eq!(season.episodes[0].id, "title:e1:1:1");
        let urls: Vec<String> = sqlx::query_scalar("SELECT url FROM titles_cache")
            .fetch_all(&pool)
            .await
            .unwrap();
        assert!(urls.iter().all(|u| !u.contains(key)), "{urls:?}");
    }
}

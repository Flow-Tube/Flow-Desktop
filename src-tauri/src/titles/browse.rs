//! The Movies & TV browse catalog: TMDB lists grouped into the sections of the Movies & TV page
//! (new and trending, movies, shows, around the world, streaming services), the personal rows
//! (continue watching, because you watched), and the full paged list behind each row's See all.

use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::browse_filters::{BrowseFilters, Filtering, Params, discover_list};
use super::company::CompanyKind;
use super::model::{SearchPage, TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use crate::db::titles as store;
use crate::errors::{AppError, AppResult};

/// TMDB serves at most this many pages of any list.
const MAX_PAGE: u32 = 500;
const ROWS_AT_ONCE: usize = 6;
/// Titles a row shows on the page; See all has the rest.
const ROW_ITEMS: usize = 20;
/// How many recently watched titles get a "Because you watched" row.
const BECAUSE_WATCHED: usize = 2;
/// Kept out of shows browsed by language or country: they would crowd out the series.
const NOT_SERIES: &str = "16,10763,10764,10767";
/// News, talk and soaps air every day; kept out of what's airing so the series show.
const NOT_DAILY: &str = "10763,10766,10767";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Group {
    Highlights,
    Movies,
    Shows,
    World,
    Streaming,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleRow {
    pub key: &'static str,
    /// The name the row's title is built around: a streaming service, or the title a row is like.
    pub label: Option<String>,
    /// The key of the full list behind See all, when there is one.
    pub more: Option<String>,
    pub items: Vec<TitleSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowsePage {
    #[serde(flatten)]
    pub page: SearchPage,
    pub label: Option<String>,
    pub filtering: Filtering,
    /// The kinds of title the list holds, for the genres worth offering.
    pub kinds: Vec<TitleKind>,
}

/// One row: TMDB lists read with the same parameters, interleaved when there are several.
struct Spec {
    key: &'static str,
    label: Option<&'static str>,
    lists: Vec<(&'static str, Option<TitleKind>)>,
    params: Vec<(&'static str, String)>,
}

fn fixed(
    key: &'static str,
    path: &'static str,
    kind: Option<TitleKind>,
    region: Option<&str>,
) -> Spec {
    Spec {
        key,
        label: None,
        lists: vec![(path, kind)],
        params: region
            .map(|r| vec![("region", r.to_string())])
            .unwrap_or_default(),
    }
}

/// A `/discover` row, most popular first, with enough votes to leave out obscure entries.
fn discover(key: &'static str, kind: TitleKind, filters: &[(&'static str, &str)]) -> Spec {
    let (path, votes) = match kind {
        TitleKind::Movie => ("/discover/movie", "100"),
        TitleKind::Tv => ("/discover/tv", "40"),
    };
    let mut params = vec![
        ("sort_by", "popularity.desc".to_string()),
        ("vote_count.gte", votes.to_string()),
    ];
    for &(name, value) in filters {
        match params.iter_mut().find(|(k, _)| *k == name) {
            Some(param) => param.1 = value.to_string(),
            None => params.push((name, value.to_string())),
        }
    }
    Spec {
        key,
        label: None,
        lists: vec![(path, Some(kind))],
        params,
    }
}

/// What a streaming service carries in the content country, shows and movies together.
fn service(key: &'static str, name: &'static str, provider: u32, region: &str) -> Spec {
    Spec {
        key,
        label: Some(name),
        lists: vec![
            ("/discover/tv", Some(TitleKind::Tv)),
            ("/discover/movie", Some(TitleKind::Movie)),
        ],
        params: vec![
            ("sort_by", "popularity.desc".to_string()),
            ("with_watch_providers", provider.to_string()),
            ("watch_region", region.to_string()),
            ("with_watch_monetization_types", "flatrate".to_string()),
        ],
    }
}

fn highlights(region: &str, today: chrono::NaiveDate) -> Vec<Spec> {
    use TitleKind::{Movie, Tv};
    let day = |offset: u64| {
        (today + chrono::Days::new(offset))
            .format("%Y-%m-%d")
            .to_string()
    };
    let (first, last) = (day(0), day(6));
    vec![
        fixed("trendingDay", "/trending/all/day", None, None),
        fixed("trending", "/trending/all/week", None, None),
        fixed(
            "nowPlaying",
            "/movie/now_playing",
            Some(Movie),
            Some(region),
        ),
        discover(
            "airingToday",
            Tv,
            &[
                ("air_date.gte", &first),
                ("air_date.lte", &first),
                ("without_genres", NOT_DAILY),
                ("vote_count.gte", "10"),
            ],
        ),
        fixed(
            "upcomingMovies",
            "/movie/upcoming",
            Some(Movie),
            Some(region),
        ),
        discover(
            "onTheAir",
            Tv,
            &[
                ("air_date.gte", &first),
                ("air_date.lte", &last),
                ("without_genres", NOT_DAILY),
                ("vote_count.gte", "10"),
            ],
        ),
    ]
}

fn genre(key: &'static str, kind: TitleKind, id: &str) -> Spec {
    discover(key, kind, &[("with_genres", id)])
}

fn movies(region: &str) -> Vec<Spec> {
    use TitleKind::Movie;
    vec![
        fixed("popularMovies", "/movie/popular", Some(Movie), Some(region)),
        // TMDB's own top rated lists let in titles with a handful of votes.
        discover(
            "topRatedMovies",
            Movie,
            &[("sort_by", "vote_average.desc"), ("vote_count.gte", "2000")],
        ),
        genre("actionMovies", Movie, "28"),
        genre("comedyMovies", Movie, "35"),
        genre("thrillerMovies", Movie, "53"),
        genre("horrorMovies", Movie, "27"),
        genre("scifiMovies", Movie, "878"),
        genre("fantasyMovies", Movie, "14"),
        genre("romanceMovies", Movie, "10749"),
        genre("crimeMovies", Movie, "80"),
        genre("animatedMovies", Movie, "16"),
        genre("familyMovies", Movie, "10751"),
        genre("documentaryMovies", Movie, "99"),
    ]
}

fn shows() -> Vec<Spec> {
    use TitleKind::Tv;
    vec![
        fixed("popularShows", "/tv/popular", Some(Tv), None),
        discover(
            "topRatedShows",
            Tv,
            &[
                ("sort_by", "vote_average.desc"),
                ("vote_count.gte", "500"),
                ("without_genres", NOT_DAILY),
            ],
        ),
        genre("dramaShows", Tv, "18"),
        genre("comedyShows", Tv, "35"),
        genre("crimeShows", Tv, "80"),
        genre("scifiShows", Tv, "10765"),
        genre("mysteryShows", Tv, "9648"),
        genre("actionShows", Tv, "10759"),
        genre("animatedShows", Tv, "16"),
        genre("realityShows", Tv, "10764"),
        genre("documentaryShows", Tv, "99"),
        genre("kidsShows", Tv, "10762"),
    ]
}

fn world() -> Vec<Spec> {
    use TitleKind::{Movie, Tv};
    vec![
        discover(
            "koreanShows",
            Tv,
            &[
                ("with_original_language", "ko"),
                ("with_genres", "18"),
                ("without_genres", NOT_SERIES),
                ("vote_count.gte", "20"),
            ],
        ),
        discover(
            "koreanMovies",
            Movie,
            &[("with_original_language", "ko"), ("vote_count.gte", "50")],
        ),
        discover(
            "japaneseShows",
            Tv,
            &[
                ("with_original_language", "ja"),
                ("without_genres", NOT_SERIES),
                ("vote_count.gte", "20"),
            ],
        ),
        discover(
            "indianMovies",
            Movie,
            &[("with_original_language", "hi"), ("vote_count.gte", "50")],
        ),
        discover(
            "spanishShows",
            Tv,
            &[
                ("with_original_language", "es"),
                ("without_genres", NOT_SERIES),
                ("vote_count.gte", "20"),
            ],
        ),
        discover(
            "turkishShows",
            Tv,
            &[
                ("with_original_language", "tr"),
                ("without_genres", NOT_SERIES),
                ("vote_count.gte", "10"),
            ],
        ),
        discover(
            "chineseShows",
            Tv,
            &[
                ("with_original_language", "zh"),
                ("with_genres", "18"),
                ("without_genres", NOT_SERIES),
                ("vote_count.gte", "10"),
            ],
        ),
        discover(
            "britishShows",
            Tv,
            &[
                ("with_origin_country", "GB"),
                ("without_genres", NOT_SERIES),
            ],
        ),
        discover(
            "frenchMovies",
            Movie,
            &[("with_original_language", "fr"), ("vote_count.gte", "50")],
        ),
    ]
}

fn streaming(region: &str) -> Vec<Spec> {
    vec![
        service("netflix", "Netflix", 8, region),
        service("primeVideo", "Prime Video", 9, region),
        service("disneyPlus", "Disney+", 337, region),
        service("hboMax", "HBO Max", 1899, region),
        service("appleTv", "Apple TV", 350, region),
        service("hulu", "Hulu", 15, region),
        service("peacock", "Peacock", 386, region),
        service("crunchyroll", "Crunchyroll", 283, region),
    ]
}

fn specs(group: Group, region: &str, today: chrono::NaiveDate) -> Vec<Spec> {
    match group {
        Group::Highlights => highlights(region, today),
        Group::Movies => movies(region),
        Group::Shows => shows(),
        Group::World => world(),
        Group::Streaming => streaming(region),
    }
}

const GROUPS: [Group; 5] = [
    Group::Highlights,
    Group::Movies,
    Group::Shows,
    Group::World,
    Group::Streaming,
];

fn today() -> chrono::NaiveDate {
    chrono::Local::now().date_naive()
}

fn spec_for(key: &str, region: &str) -> Option<Spec> {
    GROUPS
        .into_iter()
        .flat_map(|group| specs(group, region, today()))
        .find(|spec| spec.key == key)
}

/// One page of a row's lists, interleaved: a shows-and-movies row alternates between them.
async fn read(tmdb: &Tmdb, pool: &SqlitePool, spec: &Spec, page: u32) -> AppResult<SearchPage> {
    let lists = spec
        .lists
        .iter()
        .map(|&(path, kind)| (path, kind, spec.params.clone()))
        .collect();
    read_lists(tmdb, pool, lists, page).await
}

pub(super) async fn read_lists(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    lists: Vec<(&'static str, Option<TitleKind>, Params)>,
    page: u32,
) -> AppResult<SearchPage> {
    if lists.is_empty() {
        return Ok(SearchPage {
            items: Vec::new(),
            page: 1,
            total_pages: 1,
        });
    }
    let page_param = page.clamp(1, MAX_PAGE).to_string();
    let pages =
        futures_util::future::join_all(lists.into_iter().map(|(path, kind, mut params)| {
            params.push(("page", page_param.clone()));
            async move { tmdb.list_page(pool, path, &params, kind).await }
        }))
        .await;
    let mut lists = Vec::new();
    let mut total_pages = 0;
    let mut first_error = None;
    for result in pages {
        match result {
            Ok((items, _, total)) => {
                total_pages = total_pages.max(total);
                lists.push(items.into_iter());
            }
            Err(error) => {
                first_error.get_or_insert(error);
            }
        }
    }
    if lists.is_empty()
        && let Some(error) = first_error
    {
        return Err(error);
    }
    let mut items = Vec::new();
    while lists.iter().any(|list| list.len() > 0) {
        items.extend(lists.iter_mut().filter_map(Iterator::next));
    }
    Ok(SearchPage {
        items,
        page: page.max(1),
        total_pages: total_pages.min(MAX_PAGE),
    })
}

/// The rows of one section of the page; a row that fails or comes back empty is left out unless
/// every row fails.
pub async fn group(tmdb: &Tmdb, pool: &SqlitePool, group: Group) -> AppResult<Vec<TitleRow>> {
    // Each future owns its row: a closure lending one out isn't `Send` enough for a command.
    let results: Vec<(Spec, AppResult<SearchPage>)> =
        futures_util::stream::iter(specs(group, tmdb.region(), today()).into_iter().map(
            |spec| async move {
                let page = read(tmdb, pool, &spec, 1).await;
                (spec, page)
            },
        ))
        .buffered(ROWS_AT_ONCE)
        .collect()
        .await;
    let mut rows = Vec::new();
    let mut first_error = None;
    for (spec, result) in results {
        match result {
            Ok(page) if !page.items.is_empty() => rows.push(TitleRow {
                key: spec.key,
                label: spec.label.map(str::to_string),
                more: (page.total_pages > 1 || page.items.len() > ROW_ITEMS)
                    .then(|| spec.key.to_string()),
                items: page.items.into_iter().take(ROW_ITEMS).collect(),
            }),
            Ok(_) => {}
            Err(error) => {
                tracing::debug!(target: "flow_desktop::titles", row = spec.key, kind = error.kind(), "a browse row failed");
                first_error.get_or_insert(error);
            }
        }
    }
    match (rows.is_empty(), first_error) {
        (true, Some(error)) => Err(error),
        _ => Ok(rows),
    }
}

/// The key of a "more like this title" list.
fn similar_key(kind: TitleKind, tmdb: u64) -> String {
    format!("similar:{}:{tmdb}", kind_name(kind))
}

const fn kind_name(kind: TitleKind) -> &'static str {
    match kind {
        TitleKind::Movie => "movie",
        TitleKind::Tv => "tv",
    }
}

fn parse_similar(key: &str) -> Option<(TitleKind, u64)> {
    let mut parts = key.strip_prefix("similar:")?.split(':');
    let kind = match parts.next()? {
        "movie" => TitleKind::Movie,
        "tv" => TitleKind::Tv,
        _ => return None,
    };
    let tmdb = parts.next()?.parse().ok()?;
    parts.next().is_none().then_some((kind, tmdb))
}

async fn summary(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    kind: TitleKind,
    id: u64,
) -> AppResult<TitleSummary> {
    Ok(match kind {
        TitleKind::Movie => tmdb.movie(pool, id).await?.summary,
        TitleKind::Tv => tmdb.show(pool, id).await?.summary,
    })
}

async fn similar(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    kind: TitleKind,
    id: u64,
    page: u32,
) -> AppResult<SearchPage> {
    let path = format!("/{}/{id}/recommendations", kind_name(kind));
    let (items, page, total_pages) = tmdb
        .list_page(
            pool,
            &path,
            &[("page", page.clamp(1, MAX_PAGE).to_string())],
            Some(kind),
        )
        .await?;
    Ok(SearchPage {
        items,
        page,
        total_pages: total_pages.min(MAX_PAGE),
    })
}

/// The rows like the titles last watched or saved. Empty for a new profile. Titles to pick up
/// again are the continue watching shelf (`continue_watching`).
pub async fn for_you(tmdb: &Tmdb, pool: &SqlitePool) -> AppResult<Vec<TitleRow>> {
    let recent = store::recent_titles(pool).await?;
    let mut rows = Vec::new();

    let mut seeds: Vec<(&'static str, TitleKind, u64)> = recent
        .iter()
        .take(BECAUSE_WATCHED)
        .map(|title| ("becauseWatched", title.kind, title.tmdb))
        .collect();
    let library = store::library(pool).await?;
    if let Some(saved) = library.iter().find(|entry| {
        !seeds
            .iter()
            .any(|(_, kind, id)| *kind == entry.kind && *id == entry.tmdb)
    }) {
        seeds.push(("becauseSaved", saved.kind, saved.tmdb));
    }
    for (key, kind, id) in seeds {
        let (Ok(seed), Ok(page)) = (
            summary(tmdb, pool, kind, id).await,
            similar(tmdb, pool, kind, id, 1).await,
        ) else {
            continue;
        };
        if !page.items.is_empty() {
            rows.push(TitleRow {
                key,
                label: Some(seed.title),
                more: (page.total_pages > 1).then(|| similar_key(kind, id)),
                items: page.items,
            });
        }
    }
    Ok(rows)
}

/// The TMDB id in a key like `keyword:4565`, `company:420` or `network:49`.
fn id_after(key: &str, prefix: &str) -> Option<u64> {
    key.strip_prefix(prefix)?.parse().ok()
}

/// A studio's movies and shows, or the shows a network airs, most popular first.
fn company_spec(kind: CompanyKind, id: u64) -> Spec {
    let (key, lists, param) = match kind {
        CompanyKind::Company => (
            "company",
            vec![
                ("/discover/movie", Some(TitleKind::Movie)),
                ("/discover/tv", Some(TitleKind::Tv)),
            ],
            "with_companies",
        ),
        CompanyKind::Network => (
            "network",
            vec![("/discover/tv", Some(TitleKind::Tv))],
            "with_networks",
        ),
    };
    Spec {
        key,
        label: None,
        lists,
        params: vec![
            ("sort_by", "popularity.desc".to_string()),
            (param, id.to_string()),
        ],
    }
}

/// Shows and movies tagged with a keyword, most popular first.
fn keyword_spec(id: u64) -> Spec {
    Spec {
        key: "keyword",
        label: None,
        lists: vec![
            ("/discover/tv", Some(TitleKind::Tv)),
            ("/discover/movie", Some(TitleKind::Movie)),
        ],
        params: vec![
            ("sort_by", "popularity.desc".to_string()),
            ("with_keywords", id.to_string()),
        ],
    }
}

fn kinds_of(spec: &Spec) -> Vec<TitleKind> {
    let mut kinds = Vec::new();
    for &(_, kind) in &spec.lists {
        for k in kind.map_or(vec![TitleKind::Movie, TitleKind::Tv], |k| vec![k]) {
            if !kinds.contains(&k) {
                kinds.push(k);
            }
        }
    }
    kinds
}

/// A row's lists as discover queries with the filters on; `None` when one of them can't be.
async fn filtered_lists(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    spec: &Spec,
    filters: &BrowseFilters,
) -> Option<Vec<(&'static str, Option<TitleKind>, Params)>> {
    if spec.lists.iter().any(|(_, kind)| kind.is_none()) {
        return None;
    }
    let genres = if filters.genres.is_empty() {
        Vec::new()
    } else {
        super::search::genres(tmdb, pool).await.unwrap_or_default()
    };
    Some(
        spec.lists
            .iter()
            .filter_map(|&(path, kind)| {
                let kind = kind?;
                discover_list(path, kind, &spec.params, filters, &genres, today())
                    .map(|(path, params)| (path, Some(kind), params))
            })
            .collect(),
    )
}

/// Page `page` of the list behind a row's See all, with the viewer's filters.
pub async fn page(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    key: &str,
    page: u32,
    filters: &BrowseFilters,
) -> AppResult<BrowsePage> {
    if let Some((kind, id)) = parse_similar(key) {
        let label = summary(tmdb, pool, kind, id).await?.title;
        let mut found = similar(tmdb, pool, kind, id, page).await?;
        found.items.retain(|item| filters.keeps(item));
        return Ok(BrowsePage {
            page: found,
            label: Some(label),
            filtering: Filtering::Loaded,
            kinds: vec![kind],
        });
    }
    let company = [
        ("company:", CompanyKind::Company),
        ("network:", CompanyKind::Network),
    ]
    .into_iter()
    .find_map(|(prefix, kind)| Some((kind, id_after(key, prefix)?)));
    let (spec, label) = if let Some(id) = id_after(key, "keyword:") {
        let label = super::collection::keyword_name(tmdb, pool, id).await.ok();
        (keyword_spec(id), label.filter(|l| !l.is_empty()))
    } else if let Some((kind, id)) = company {
        let label = super::company::company(tmdb, pool, kind, id)
            .await
            .ok()
            .map(|c| c.name);
        (company_spec(kind, id), label.filter(|l| !l.is_empty()))
    } else {
        let spec = spec_for(key, tmdb.region())
            .ok_or_else(|| AppError::Validation(format!("No list is called {key}")))?;
        let label = spec.label.map(str::to_string);
        (spec, label)
    };
    let kinds = kinds_of(&spec);
    let discoverable = spec.lists.iter().all(|(_, kind)| kind.is_some());
    let filtering = if discoverable {
        Filtering::Discover
    } else {
        Filtering::Loaded
    };
    let found = if filters.is_empty() {
        read(tmdb, pool, &spec, page).await?
    } else if let Some(lists) = filtered_lists(tmdb, pool, &spec, filters).await {
        read_lists(tmdb, pool, lists, page).await?
    } else {
        let mut found = read(tmdb, pool, &spec, page).await?;
        found.items.retain(|item| filters.keeps(item));
        found
    };
    Ok(BrowsePage {
        page: found,
        label,
        filtering,
        kinds,
    })
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn pool() -> SqlitePool {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        pool
    }

    #[test]
    fn row_keys_are_unique() {
        let keys: Vec<&str> = GROUPS
            .into_iter()
            .flat_map(|g| specs(g, "US", today()))
            .map(|s| s.key)
            .collect();
        let unique: std::collections::HashSet<_> = keys.iter().collect();
        assert_eq!(keys.len(), unique.len());
        assert!(spec_for("netflix", "US").is_some());
        assert!(spec_for("nothing", "US").is_none());
    }

    #[test]
    fn keyword_keys_name_a_number() {
        assert_eq!(id_after("keyword:4565", "keyword:"), Some(4565));
        assert_eq!(id_after("keyword:x", "keyword:"), None);
        assert_eq!(id_after("network:49", "company:"), None);
        let network = company_spec(CompanyKind::Network, 49);
        assert_eq!(network.lists, [("/discover/tv", Some(TitleKind::Tv))]);
        assert!(
            network
                .params
                .contains(&("with_networks", "49".to_string()))
        );
        assert_eq!(company_spec(CompanyKind::Company, 420).lists.len(), 2);
        assert_eq!(id_after("trending", "keyword:"), None);
    }

    #[test]
    fn similar_keys_round_trip() {
        assert_eq!(
            parse_similar(&similar_key(TitleKind::Tv, 1399)),
            Some((TitleKind::Tv, 1399))
        );
        assert_eq!(
            parse_similar("similar:movie:603"),
            Some((TitleKind::Movie, 603))
        );
        assert_eq!(parse_similar("similar:movie:603:1"), None);
        assert_eq!(parse_similar("similar:person:1"), None);
        assert_eq!(parse_similar("netflix"), None);
    }

    #[tokio::test]
    async fn rows_that_fail_or_are_empty_are_left_out() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/tv/popular"))
            .respond_with(ResponseTemplate::new(200).set_body_string(
                r#"{"page":1,"total_pages":3,"results":[{"id":1399,"name":"Game of Thrones"}]}"#,
            ))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/tv/top_rated"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_string(r#"{"page":1,"total_pages":1,"results":[]}"#),
            )
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(500))
            .mount(&server)
            .await;
        let pool = pool().await;
        let rows = group(
            &Tmdb::for_tests(server.uri(), Some("tok")),
            &pool,
            Group::Shows,
        )
        .await
        .unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].key, rows[0].more.as_deref()),
            ("popularShows", Some("popularShows"))
        );
        assert_eq!(rows[0].items[0].kind, TitleKind::Tv);
    }

    #[tokio::test]
    async fn service_rows_alternate_shows_and_movies() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/discover/tv"))
            .and(query_param("with_watch_providers", "8"))
            .and(query_param("watch_region", "US"))
            .respond_with(ResponseTemplate::new(200).set_body_string(
                r#"{"page":2,"total_pages":4,"results":[{"id":1,"name":"A"},{"id":2,"name":"B"},{"id":3,"name":"C"}]}"#,
            ))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/discover/movie"))
            .respond_with(
                ResponseTemplate::new(200).set_body_string(
                    r#"{"page":2,"total_pages":9,"results":[{"id":10,"title":"X"}]}"#,
                ),
            )
            .mount(&server)
            .await;
        let pool = pool().await;
        let found = page(
            &Tmdb::for_tests(server.uri(), Some("tok")),
            &pool,
            "netflix",
            2,
            &BrowseFilters::default(),
        )
        .await
        .unwrap();
        let titles: Vec<&str> = found.page.items.iter().map(|t| t.title.as_str()).collect();
        assert_eq!(titles, ["A", "X", "B", "C"]);
        assert_eq!(
            (
                found.page.page,
                found.page.total_pages,
                found.label.as_deref()
            ),
            (2, 9, Some("Netflix"))
        );
    }
}

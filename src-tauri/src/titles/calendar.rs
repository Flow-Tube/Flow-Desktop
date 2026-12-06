//! The Movies & TV calendar (Q6): what comes out between two days, general releases and the
//! viewer's own titles together. Movies are TMDB's releases in the content country, TV is what TMDB
//! lists as airing each day, anime is `AniList`'s airing schedule (with exact times). The viewer's
//! titles (Plan to watch, Watching, or with a reminder) are added from their own details, so they
//! show even when no general list has them, and are marked `mine`. Each source can fail alone.

use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;

use chrono::{Duration as Days, NaiveDate};
use futures_util::StreamExt as _;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::anilist::{Media, graphql, reference};
use super::catalog::match_title;
use super::model::{TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use super::tracker::TrackStatus;
use crate::db::titles::{self as store, LibraryEntry};
use crate::errors::{AppError, AppResult};

/// The longest range asked at once: six weeks of a month grid, with room.
pub const MAX_DAYS: i64 = 62;
const MOVIE_PAGES: u32 = 3;
/// The most popular shows kept per day; TMDB lists hundreds, most of them daily programmes.
const SHOWS_PER_DAY: usize = 8;
/// The most popular releases kept per day; past these come small screenings few would look for.
const MOVIES_PER_DAY: usize = 6;
/// News, reality, soap and talk: daily programmes that would fill every day.
const DAILY_GENRES: &str = "10763|10764|10766|10767";
/// Leaves out the many small local programmes nobody outside their country follows.
const MIN_SHOW_VOTES: u32 = 50;
/// The airing and upcoming anime the calendar follows, most popular first; the rest is niche.
const RELEASING: u32 = 50;
const UPCOMING: u32 = 25;
/// Pages of airings read in one request: 75 weekly shows over 62 days fit with room.
const SCHEDULE_PAGES: u32 = 12;
const ANIME_FRESH_SECS: i64 = 6 * 3_600;
/// The viewer's titles read for dates at most.
const MINE_READ: usize = 80;
const AT_ONCE: usize = 4;

const POPULAR_QUERY: &str = r"query ($releasing: Int, $upcoming: Int) {
  releasing: Page(perPage: $releasing) { media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC, isAdult: false) { ...entry } }
  upcoming: Page(perPage: $upcoming) { media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) { ...entry } }
}
fragment entry on Media { id format seasonYear startDate { year } title { romaji english native } synonyms }";

/// Every page of the shows' airings in one request, as aliases `p1`, `p2` and on, so a month
/// costs one call against `AniList`'s rate limit instead of a dozen.
fn schedule_query() -> String {
    let mut pages = String::new();
    for page in 1..=SCHEDULE_PAGES {
        let _ = write!(
            pages,
            " p{page}: Page(page: {page}, perPage: 50) {{ airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {{ airingAt episode mediaId }} }}"
        );
    }
    format!("query ($ids: [Int], $from: Int, $to: Int) {{{pages} }}")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EventKind {
    Movie,
    Tv,
    Anime,
}

/// One release on one day.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    /// Stable across reads, for lists and the .ics `UID`.
    pub id: String,
    pub kind: EventKind,
    pub title: TitleSummary,
    /// `YYYY-MM-DD`. TMDB gives only a date; for an exact time this is its UTC day, and the page
    /// shows it on the viewer's own day.
    pub date: String,
    /// The exact airing time, in ms, from `AniList`.
    pub at: Option<i64>,
    pub season: Option<u32>,
    /// The episode: TMDB's number in its season, or `AniList`'s count for anime.
    pub episode: Option<u32>,
    /// One of the viewer's titles: Plan to watch, Watching, or with a reminder.
    pub mine: bool,
    pub status: Option<TrackStatus>,
    /// Whether its reminder is on.
    pub remind: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalendarRange {
    pub events: Vec<CalendarEvent>,
    /// Some source couldn't be read, so the days may be missing releases.
    pub incomplete: bool,
}

/// The days asked for, checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Range {
    pub from: NaiveDate,
    pub to: NaiveDate,
}

impl Range {
    pub fn parse(from: &str, to: &str) -> AppResult<Self> {
        let day = |text: &str| {
            NaiveDate::parse_from_str(text, "%Y-%m-%d")
                .map_err(|_| AppError::Validation("Invalid date".into()))
        };
        let (from, to) = (day(from)?, day(to)?);
        let days = (to - from).num_days();
        if !(0..MAX_DAYS).contains(&days) {
            return Err(AppError::Validation("Invalid date range".into()));
        }
        Ok(Self { from, to })
    }

    fn contains(self, date: &str) -> bool {
        NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok_and(|d| d >= self.from && d <= self.to)
    }

    fn days(self) -> impl Iterator<Item = NaiveDate> {
        self.from.iter_days().take_while(move |d| *d <= self.to)
    }

    /// Seconds from 14 hours before the first day to 14 after the last (UTC), so every time zone's
    /// days are covered; the page keeps only its own.
    fn seconds(self) -> (i64, i64) {
        let midnight = |day: NaiveDate| day.and_time(chrono::NaiveTime::MIN).and_utc().timestamp();
        let margin = Days::hours(14).num_seconds();
        (
            midnight(self.from) - margin,
            midnight(self.to + Days::days(1)) + margin,
        )
    }
}

/// Whether a tracked title belongs to the viewer's own calendar.
fn is_mine(entry: &LibraryEntry) -> bool {
    matches!(entry.status, TrackStatus::Plan | TrackStatus::Watching) || entry.remind == Some(true)
}

fn reminds(entry: &LibraryEntry) -> bool {
    super::tracker::reminds(entry.status, entry.remind)
}

fn event(
    kind: EventKind,
    title: TitleSummary,
    date: String,
    episode: Option<(u32, u32)>,
) -> CalendarEvent {
    let id = match episode {
        Some((season, number)) => format!("{}:{season}:{number}", title.id),
        None => format!("{}:{date}", title.id),
    };
    CalendarEvent {
        id,
        kind,
        title,
        date,
        at: None,
        season: episode.map(|e| e.0),
        episode: episode.map(|e| e.1),
        mine: false,
        status: None,
        remind: false,
    }
}

/// Movies released in the content country, most popular first.
async fn general_movies(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    range: Range,
) -> AppResult<Vec<CalendarEvent>> {
    let mut events = Vec::new();
    for page in 1..=MOVIE_PAGES {
        let params = [
            ("region", tmdb.region().to_string()),
            ("release_date.gte", range.from.to_string()),
            ("release_date.lte", range.to.to_string()),
            ("with_release_type", "2|3".to_string()),
            ("sort_by", "popularity.desc".to_string()),
            ("page", page.to_string()),
        ];
        let (items, pages) = tmdb
            .dated_page(pool, "/discover/movie", &params, TitleKind::Movie)
            .await?;
        events.extend(items.into_iter().filter_map(|(title, date)| {
            let date = date.filter(|d| range.contains(d))?;
            Some(event(EventKind::Movie, title, date, None))
        }));
        if page >= pages {
            break;
        }
    }
    Ok(most_popular_per_day(events, MOVIES_PER_DAY))
}

/// Releases with a poster, at most `per_day` a day, keeping the popularity order they came in.
fn most_popular_per_day(events: Vec<CalendarEvent>, per_day: usize) -> Vec<CalendarEvent> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    events
        .into_iter()
        .filter(|e| e.title.poster.is_some())
        .filter(|e| {
            let count = counts.entry(e.date.clone()).or_default();
            *count += 1;
            *count <= per_day
        })
        .collect()
}

/// Each day's most popular shows with an episode airing, daily programmes left out.
async fn general_shows(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    range: Range,
) -> AppResult<Vec<CalendarEvent>> {
    let days: Vec<NaiveDate> = range.days().collect();
    let pages = crate::api::http::bounded_join(days, AT_ONCE, |day| async move {
        let params = [
            ("air_date.gte", day.to_string()),
            ("air_date.lte", day.to_string()),
            ("without_genres", DAILY_GENRES.to_string()),
            ("vote_count.gte", MIN_SHOW_VOTES.to_string()),
            ("sort_by", "popularity.desc".to_string()),
        ];
        tmdb.dated_page(pool, "/discover/tv", &params, TitleKind::Tv)
            .await
            .map(|(items, _)| (day, items))
    })
    .await;
    let mut events = Vec::new();
    for page in pages {
        let (day, items) = page?;
        events.extend(
            items
                .into_iter()
                .take(SHOWS_PER_DAY)
                .map(|(title, _)| event(EventKind::Tv, title, day.to_string(), None)),
        );
    }
    Ok(events)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScheduleEntry {
    airing_at: i64,
    episode: u32,
    media_id: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SchedulePage {
    #[serde(default)]
    airing_schedules: Vec<ScheduleEntry>,
}

#[derive(Deserialize)]
struct MediaPage {
    #[serde(default)]
    media: Vec<Media>,
}

#[derive(Deserialize)]
struct Popular {
    releasing: Option<MediaPage>,
    upcoming: Option<MediaPage>,
}

#[derive(Deserialize)]
struct Reply<T> {
    data: Option<T>,
}

fn data<T: serde::de::DeserializeOwned>(text: &str) -> AppResult<T> {
    serde_json::from_str::<Reply<T>>(text)?
        .data
        .ok_or_else(|| AppError::Network("AniList sent no data".into()))
}

/// The followed shows, airing ones first, each once.
fn followed(popular: Popular) -> Vec<Media> {
    let mut seen = HashSet::new();
    [popular.releasing, popular.upcoming]
        .into_iter()
        .flatten()
        .flat_map(|page| page.media)
        .filter(|m| seen.insert(m.id))
        .collect()
}

/// Every page's airings in time order, each episode once.
fn airings(pages: HashMap<String, SchedulePage>) -> Vec<ScheduleEntry> {
    let mut all: Vec<ScheduleEntry> = pages
        .into_values()
        .flat_map(|page| page.airing_schedules)
        .collect();
    all.sort_by_key(|a| (a.airing_at, a.media_id, a.episode));
    all.dedup_by_key(|a| (a.media_id, a.episode));
    all
}

/// `AniList`'s airing schedule, matched to TMDB shows.
async fn anime(tmdb: &Tmdb, pool: &SqlitePool, range: Range) -> AppResult<Vec<CalendarEvent>> {
    let endpoint = super::anilist::ENDPOINT;
    let body = serde_json::json!({
        "query": POPULAR_QUERY,
        "variables": { "releasing": RELEASING, "upcoming": UPCOMING },
    });
    let key = format!("{endpoint}#calendar/followed");
    let shows = followed(data(&graphql(pool, &key, ANIME_FRESH_SECS, &body).await?)?);
    let ids: Vec<u64> = shows.iter().map(|m| m.id).collect();
    let (from, to) = range.seconds();
    let body = serde_json::json!({
        "query": schedule_query(),
        "variables": { "ids": ids, "from": from, "to": to },
    });
    let key = format!("{endpoint}#calendar/{from}-{to}");
    let airings = airings(data(&graphql(pool, &key, ANIME_FRESH_SECS, &body).await?)?);
    let airing: HashSet<u64> = airings.iter().map(|a| a.media_id).collect();
    let references: Vec<(u64, super::catalog::Reference)> = shows
        .iter()
        .filter(|m| airing.contains(&m.id))
        .map(|m| (m.id, reference(m)))
        .collect();
    let matched: HashMap<u64, TitleSummary> = futures_util::stream::iter(references)
        .map(
            |(id, reference)| async move { Some((id, match_title(tmdb, pool, &reference).await?)) },
        )
        .buffer_unordered(AT_ONCE)
        .filter_map(|found| async move { found })
        .collect()
        .await;
    Ok(airings
        .into_iter()
        .filter_map(|airing| {
            let title = matched.get(&airing.media_id)?.clone();
            let at = chrono::DateTime::from_timestamp(airing.airing_at, 0)?;
            Some(CalendarEvent {
                id: format!("anilist:{}:{}", airing.media_id, airing.episode),
                at: Some(at.timestamp_millis()),
                episode: Some(airing.episode),
                ..event(
                    EventKind::Anime,
                    title,
                    at.format("%Y-%m-%d").to_string(),
                    None,
                )
            })
        })
        .collect())
}

/// The viewer's movies and shows, from their own details: a movie's release, and a show's aired
/// episodes of its current season and its next one.
async fn mine(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    range: Range,
    library: &[LibraryEntry],
) -> AppResult<Vec<CalendarEvent>> {
    let entries: Vec<(TitleKind, u64)> = library
        .iter()
        .filter(|e| is_mine(e))
        .take(MINE_READ)
        .map(|e| (e.kind, e.tmdb))
        .collect();
    let found = crate::api::http::bounded_join(entries, AT_ONCE, |(kind, id)| async move {
        match kind {
            TitleKind::Movie => {
                let movie = tmdb.movie(pool, id).await?;
                let date = movie
                    .local_release
                    .clone()
                    .or_else(|| movie.release_date.clone())
                    .filter(|d| range.contains(d));
                Ok::<_, AppError>(
                    date.map(|d| event(EventKind::Movie, movie.summary, d, None))
                        .into_iter()
                        .collect::<Vec<_>>(),
                )
            }
            TitleKind::Tv => {
                let show = tmdb.show(pool, id).await?;
                let Some(next) = show.next_episode.clone() else {
                    return Ok(Vec::new());
                };
                let season = tmdb.season(pool, id, next.season).await?;
                Ok(season
                    .episodes
                    .iter()
                    .filter_map(|e| {
                        let date = e.air_date.clone().filter(|d| range.contains(d))?;
                        Some(event(
                            EventKind::Tv,
                            show.summary.clone(),
                            date,
                            Some((season.number, e.number)),
                        ))
                    })
                    .collect())
            }
        }
    })
    .await;
    let mut events = Vec::new();
    let mut failed = None;
    for result in found {
        match result {
            Ok(found) => events.extend(found),
            Err(error) => failed = Some(error),
        }
    }
    match failed {
        Some(error) if events.is_empty() => Err(error),
        _ => Ok(events),
    }
}

/// One list of every source, in the order given: a title's own dated episode replaces a general
/// "airing today" line for it, an anime airing replaces both on its day, a movie keeps its first
/// date (the content country's, from the general list, before its worldwide one), and tracked
/// titles are marked. Within a day the sources' own order, most popular first, stays.
fn merge(sources: Vec<Vec<CalendarEvent>>, library: &[LibraryEntry]) -> Vec<CalendarEvent> {
    let all: Vec<CalendarEvent> = sources.into_iter().flatten().collect();
    // Shows on a day that a more precise line already covers.
    let covered: HashSet<(String, String)> = all
        .iter()
        .filter(|e| e.kind == EventKind::Anime || e.episode.is_some())
        .map(|e| (e.title.id.clone(), e.date.clone()))
        .collect();
    let anime_days: HashSet<(String, String)> = all
        .iter()
        .filter(|e| e.kind == EventKind::Anime)
        .map(|e| (e.title.id.clone(), e.date.clone()))
        .collect();
    let tracked: HashMap<&str, &LibraryEntry> =
        library.iter().map(|e| (e.id.as_str(), e)).collect();
    let mut seen = HashSet::new();
    let mut movies = HashSet::new();
    let mut events: Vec<CalendarEvent> = all
        .into_iter()
        .filter(|e| {
            let key = (e.title.id.clone(), e.date.clone());
            match e.kind {
                EventKind::Tv if e.episode.is_none() => !covered.contains(&key),
                EventKind::Tv => !anime_days.contains(&key),
                EventKind::Movie => movies.insert(e.title.id.clone()),
                EventKind::Anime => true,
            }
        })
        .filter(|e| seen.insert(e.id.clone()))
        .map(|mut e| {
            if let Some(entry) = tracked.get(e.title.id.as_str()) {
                e.mine = is_mine(entry);
                e.status = Some(entry.status);
                e.remind = reminds(entry);
            }
            e
        })
        .collect();
    events.sort_by(|a, b| a.date.cmp(&b.date));
    events
}

/// Everything out between the two days, the viewer's titles marked.
pub async fn calendar(tmdb: &Tmdb, pool: &SqlitePool, range: Range) -> AppResult<CalendarRange> {
    let library = store::library(pool).await?;
    let (movies, shows, anime, own) = futures_util::join!(
        general_movies(tmdb, pool, range),
        general_shows(tmdb, pool, range),
        anime(tmdb, pool, range),
        mine(tmdb, pool, range, &library),
    );
    let mut sources = Vec::new();
    let mut errors = Vec::new();
    for (name, result) in [
        ("movies", movies),
        ("shows", shows),
        ("anime", anime),
        ("mine", own),
    ] {
        match result {
            Ok(events) => sources.push(events),
            Err(error) => {
                tracing::warn!(source = name, %error, "a calendar source failed");
                errors.push(error);
            }
        }
    }
    if sources.is_empty()
        && let Some(error) = errors.into_iter().next()
    {
        return Err(error);
    }
    Ok(CalendarRange {
        incomplete: sources.len() < 4,
        events: merge(sources, &library),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary(id: &str, kind: TitleKind, tmdb: u64, title: &str) -> TitleSummary {
        TitleSummary {
            id: id.into(),
            kind,
            tmdb,
            title: title.into(),
            original_title: title.into(),
            year: None,
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating: None,
        }
    }

    #[test]
    fn each_day_keeps_its_most_popular_releases_with_a_poster() {
        let movie = |tmdb: u64, date: &str, poster: bool| {
            let mut title = summary(&format!("title:m{tmdb}"), TitleKind::Movie, tmdb, "M");
            title.poster = poster.then(|| format!("/{tmdb}.jpg"));
            event(EventKind::Movie, title, date.into(), None)
        };
        let events = vec![
            movie(1, "2026-12-04", true),
            movie(2, "2026-12-04", false),
            movie(3, "2026-12-04", true),
            movie(4, "2026-12-04", true),
            movie(5, "2026-12-05", true),
        ];
        let kept: Vec<u64> = most_popular_per_day(events, 2)
            .into_iter()
            .map(|e| e.title.tmdb)
            .collect();
        assert_eq!(kept, [1, 3, 5]);
    }

    #[test]
    fn ranges_are_checked_and_cover_every_time_zone() {
        let range = Range::parse("2026-12-01", "2026-12-31").unwrap();
        assert!(range.contains("2026-12-31") && !range.contains("2027-01-01"));
        assert_eq!(range.days().count(), 31);
        let (from, to) = range.seconds();
        // 30 Nov 10:00 UTC to 1 Jan 14:00 UTC.
        assert_eq!((from, to), (1_796_032_800, 1_798_812_000));
        assert!(Range::parse("2026-12-31", "2026-12-01").is_err());
        assert!(Range::parse("2026-01-01", "2026-12-31").is_err());
        assert!(Range::parse("yesterday", "2026-12-31").is_err());
    }

    #[test]
    fn precise_lines_replace_general_ones_and_tracked_titles_are_marked() {
        let show = summary("title:t1", TitleKind::Tv, 1, "Show");
        let anime_show = summary("title:t2", TitleKind::Tv, 2, "Anime");
        let movie = summary("title:m3", TitleKind::Movie, 3, "Movie");
        let general = vec![
            event(EventKind::Tv, show.clone(), "2026-12-05".into(), None),
            event(EventKind::Tv, anime_show.clone(), "2026-12-06".into(), None),
            event(EventKind::Movie, movie.clone(), "2026-12-04".into(), None),
        ];
        let own = vec![
            event(
                EventKind::Tv,
                show.clone(),
                "2026-12-05".into(),
                Some((2, 5)),
            ),
            event(
                EventKind::Tv,
                anime_show.clone(),
                "2026-12-06".into(),
                Some((1, 9)),
            ),
            event(EventKind::Movie, movie.clone(), "2026-12-04".into(), None),
        ];
        let anime = vec![CalendarEvent {
            id: "anilist:9:9".into(),
            at: Some(1),
            episode: Some(9),
            ..event(EventKind::Anime, anime_show, "2026-12-06".into(), None)
        }];
        let watching = LibraryEntry {
            status: TrackStatus::Watching,
            ..LibraryEntry::untracked(TitleKind::Tv, 1, "Show".into(), None, None)
        };
        let dropped = LibraryEntry {
            status: TrackStatus::Dropped,
            ..LibraryEntry::untracked(TitleKind::Movie, 3, "Movie".into(), None, None)
        };
        let events = merge(vec![general, own, anime], &[watching, dropped]);
        let ids: Vec<&str> = events.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["title:m3:2026-12-04", "title:t1:2:5", "anilist:9:9"]);
        assert!(!events[0].mine && events[0].status == Some(TrackStatus::Dropped));
        assert!(events[1].mine && events[1].remind);
    }

    #[test]
    fn the_schedule_reads_every_page_in_time_order_once() {
        let popular: Popular = data(&serde_json::json!({"data": {
            "releasing": {"media": [{"id": 1, "format": "TV", "title": {"romaji": "A"}}, {"id": 2, "format": "TV", "title": {"romaji": "B"}}]},
            "upcoming": {"media": [{"id": 2, "format": "TV", "title": {"romaji": "B"}}, {"id": 3, "format": "MOVIE", "title": {"romaji": "C"}}]}
        }}).to_string())
        .unwrap();
        assert_eq!(
            followed(popular).iter().map(|m| m.id).collect::<Vec<_>>(),
            [1, 2, 3]
        );
        let pages: HashMap<String, SchedulePage> = data(&serde_json::json!({"data": {
            "p1": {"airingSchedules": [{"airingAt": 20, "episode": 9, "mediaId": 1}, {"airingAt": 30, "episode": 4, "mediaId": 2}]},
            "p2": {"airingSchedules": [{"airingAt": 10, "episode": 8, "mediaId": 1}, {"airingAt": 30, "episode": 4, "mediaId": 2}]},
            "p3": {"airingSchedules": []}
        }}).to_string())
        .unwrap();
        let read: Vec<(i64, u64, u32)> = airings(pages)
            .into_iter()
            .map(|a| (a.airing_at, a.media_id, a.episode))
            .collect();
        assert_eq!(read, [(10, 1, 8), (20, 1, 9), (30, 2, 4)]);
        assert!(data::<Popular>(r#"{"data": null}"#).is_err());
        let query = schedule_query();
        assert!(
            query.contains(" p1: Page(page: 1,")
                && query.contains(&format!(" p{SCHEDULE_PAGES}: "))
        );
    }

    #[tokio::test]
    async fn my_titles_come_from_their_own_details() {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, ResponseTemplate};
        let server = wiremock::MockServer::start().await;
        let mount = |route: &'static str, body: serde_json::Value| {
            Mock::given(method("GET"))
                .and(path(route))
                .respond_with(ResponseTemplate::new(200).set_body_json(body))
        };
        mount(
            "/movie/3",
            serde_json::json!({"id": 3, "title": "Movie", "release_date": "2026-12-18"}),
        )
        .mount(&server)
        .await;
        mount("/tv/1", serde_json::json!({"id": 1, "name": "Show", "status": "Returning Series",
            "next_episode_to_air": {"season_number": 2, "episode_number": 5, "air_date": "2026-12-05"}}))
            .mount(&server)
            .await;
        mount(
            "/tv/1/season/2",
            serde_json::json!({"season_number": 2, "episodes": [
                {"episode_number": 4, "air_date": "2026-11-28"},
                {"episode_number": 5, "air_date": "2026-12-05"},
                {"episode_number": 6, "air_date": "2026-12-12"}
            ]}),
        )
        .mount(&server)
        .await;
        let tmdb = Tmdb::for_tests(server.uri(), Some("tok"));
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let library = [
            LibraryEntry::untracked(TitleKind::Movie, 3, "Movie".into(), None, None),
            LibraryEntry {
                status: TrackStatus::Watching,
                ..LibraryEntry::untracked(TitleKind::Tv, 1, "Show".into(), None, None)
            },
            LibraryEntry {
                status: TrackStatus::Dropped,
                ..LibraryEntry::untracked(TitleKind::Tv, 9, "Gone".into(), None, None)
            },
        ];
        let range = Range::parse("2026-12-01", "2026-12-31").unwrap();
        let events = merge(
            vec![mine(&tmdb, &pool, range, &library).await.unwrap()],
            &library,
        );
        let ids: Vec<&str> = events.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["title:t1:2:5", "title:t1:2:6", "title:m3:2026-12-18"]);
        assert!(events.iter().all(|e| e.mine));
    }
}

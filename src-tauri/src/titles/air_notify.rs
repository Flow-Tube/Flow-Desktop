//! New episode and release notifications for Movies & TV (Q5). When an episode of a show with
//! reminders on has aired, or a movie with a reminder comes out in the content country, one
//! `NEW_EPISODE` or `RELEASE` line goes to the notification inbox and out as a system notification.
//! `title_air_notified` keeps what went out, so each goes out once; a release only counts for a few
//! days, so turning a reminder on never brings up old ones. Runs with the subscription poll, only
//! while Movies & TV and notifications are on.

use std::collections::{BTreeSet, HashSet};

use chrono::NaiveDate;
use futures_util::StreamExt as _;
use sqlx::SqlitePool;
use tauri::AppHandle;

use super::id::TitleId;
use super::model::TitleKind;
use super::tmdb::Tmdb;
use super::tracker::{TrackStatus, reminds};
use crate::db::titles::{self as store, LibraryEntry};
use crate::errors::AppResult;
use crate::services::notification_service::{PendingNotification, deliver, notifications_on};

pub const KIND_NEW_EPISODE: &str = "NEW_EPISODE";
pub const KIND_RELEASE: &str = "RELEASE";
/// Days a release still counts as new, so a pass missed while the app was closed isn't lost.
const FRESH_DAYS: i64 = 3;
const MAX_TITLES: usize = 100;
const AT_ONCE: usize = 4;

/// Something out that a reminder asked about: one movie, or one show's new episodes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Aired {
    /// The movie, or each new episode; the first one names the notification and opens.
    pub ids: Vec<TitleId>,
    pub kind: &'static str,
    /// The notification's line: the episode, the episodes, or the movie's title.
    pub headline: String,
    /// The show's name; empty for a movie, whose headline names it.
    pub show: String,
    pub image: Option<String>,
}

/// Whether a date (`YYYY-MM-DD`) has come and is at most a few days back.
fn fresh(date: Option<&str>, today: NaiveDate) -> bool {
    date.and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
        .is_some_and(|d| d <= today && (today - d).num_days() < FRESH_DAYS)
}

/// "S2 E5 · Name" for one episode, "S2 E5 to E8" for several.
fn episode_headline(season: u32, episodes: &[(u32, String)]) -> String {
    match episodes {
        [(number, name)] if !name.trim().is_empty() => format!("S{season} E{number} · {name}"),
        [(number, _)] => format!("S{season} E{number}"),
        [(first, _), .., (last, _)] => format!("S{season} E{first} to E{last}"),
        [] => String::new(),
    }
}

async fn show_aired(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    id: u64,
    today: NaiveDate,
) -> AppResult<Vec<Aired>> {
    let show = tmdb.show(pool, id).await?;
    // TMDB moves an episode from next to last once it airs; either may be today's.
    let seasons: BTreeSet<u32> = [show.last_episode.as_ref(), show.next_episode.as_ref()]
        .into_iter()
        .flatten()
        .filter(|e| fresh(e.air_date.as_deref(), today))
        .map(|e| e.season)
        .collect();
    if seasons.is_empty() {
        return Ok(Vec::new());
    }
    let watched: HashSet<String> = store::progress_for(pool, TitleKind::Tv, id)
        .await?
        .into_iter()
        .filter(|row| row.watched)
        .map(|row| row.media_id)
        .collect();
    let mut aired = Vec::new();
    for number in seasons {
        let season = tmdb.season(pool, id, number).await?;
        let new: Vec<_> = season
            .episodes
            .iter()
            .filter(|e| fresh(e.air_date.as_deref(), today) && !watched.contains(&e.id))
            .collect();
        let Some(first) = new.first() else { continue };
        aired.push(Aired {
            ids: new
                .iter()
                .map(|e| TitleId::Episode {
                    show: id,
                    season: number,
                    episode: e.number,
                })
                .collect(),
            kind: KIND_NEW_EPISODE,
            headline: episode_headline(
                number,
                &new.iter()
                    .map(|e| (e.number, e.name.clone()))
                    .collect::<Vec<_>>(),
            ),
            show: show.summary.title.clone(),
            image: first
                .still
                .clone()
                .or_else(|| show.summary.backdrop.clone()),
        });
    }
    Ok(aired)
}

async fn movie_aired(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    id: u64,
    today: NaiveDate,
) -> AppResult<Option<Aired>> {
    let movie = tmdb.movie(pool, id).await?;
    let date = movie
        .local_release
        .clone()
        .or_else(|| movie.release_date.clone());
    if !fresh(date.as_deref(), today) {
        return Ok(None);
    }
    let watched = store::progress_for(pool, TitleKind::Movie, id)
        .await?
        .iter()
        .any(|row| row.watched);
    Ok((!watched).then(|| Aired {
        ids: vec![TitleId::Movie(id)],
        kind: KIND_RELEASE,
        headline: movie.summary.title.clone(),
        show: String::new(),
        image: movie.summary.backdrop.or(movie.summary.poster),
    }))
}

/// Titles whose reminders are on, newest changes first.
fn reminded(library: &[LibraryEntry]) -> Vec<(TitleKind, u64)> {
    library
        .iter()
        .filter(|e| e.status != TrackStatus::Completed && reminds(e.status, e.remind))
        .take(MAX_TITLES)
        .map(|e| (e.kind, e.tmdb))
        .collect()
}

/// What came out for the viewer's reminders and hasn't been announced yet.
pub async fn due(tmdb: &Tmdb, pool: &SqlitePool, today: NaiveDate) -> AppResult<Vec<Aired>> {
    let titles = reminded(&store::library(pool).await?);
    let found: Vec<Vec<Aired>> = futures_util::stream::iter(titles)
        .map(|(kind, id)| async move {
            let found = match kind {
                TitleKind::Tv => show_aired(tmdb, pool, id, today).await,
                TitleKind::Movie => movie_aired(tmdb, pool, id, today)
                    .await
                    .map(|m| m.into_iter().collect()),
            };
            found.unwrap_or_else(|error| {
                tracing::warn!(tmdb = id, %error, "a reminder check failed");
                Vec::new()
            })
        })
        .buffer_unordered(AT_ONCE)
        .collect()
        .await;
    let aired: Vec<Aired> = found.into_iter().flatten().collect();
    let ids: Vec<String> = aired
        .iter()
        .flat_map(|a| a.ids.iter().map(ToString::to_string))
        .collect();
    let told = store::air_notified(pool, &ids).await?;
    Ok(aired
        .into_iter()
        .filter_map(|mut a| {
            a.ids.retain(|id| !told.contains(&id.to_string()));
            (!a.ids.is_empty()).then_some(a)
        })
        .collect())
}

fn pending(aired: &Aired) -> PendingNotification {
    PendingNotification {
        // A title id has a colon, so the inbox never takes it for a YouTube video.
        video_id: aired.ids[0].to_string(),
        title: aired.headline.clone(),
        channel_id: None,
        channel_name: aired.show.clone(),
        thumbnail_url: aired.image.clone(),
        published_text: None,
        kind: aired.kind,
    }
}

/// One pass: announces what came out and keeps it from going out again.
pub async fn poll(app: &AppHandle, pool: &SqlitePool) -> AppResult<usize> {
    let titles_on = matches!(
        crate::db::settings::get_setting(pool, "titles_enabled").await,
        Ok(Some(ref value)) if value == "true"
    );
    if !titles_on || !notifications_on(pool).await {
        return Ok(0);
    }
    let today = chrono::Utc::now().date_naive();
    let aired = due(&Tmdb::from_settings(), pool, today).await?;
    if aired.is_empty() {
        return Ok(0);
    }
    let ids: Vec<String> = aired
        .iter()
        .flat_map(|a| a.ids.iter().map(ToString::to_string))
        .collect();
    store::mark_air_notified(pool, &ids, chrono::Utc::now().timestamp_millis()).await?;
    let pending: Vec<PendingNotification> = aired.iter().map(pending).collect();
    deliver(app, pool, &pending).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn only_the_last_few_days_count() {
        let today = day("2026-12-10");
        assert!(fresh(Some("2026-12-10"), today));
        assert!(fresh(Some("2026-12-08"), today));
        assert!(!fresh(Some("2026-12-07"), today));
        assert!(!fresh(Some("2026-12-11"), today));
        assert!(!fresh(None, today));
        assert!(!fresh(Some("soon"), today));
    }

    #[test]
    fn headlines_name_one_episode_or_span_several() {
        assert_eq!(
            episode_headline(2, &[(5, "The Long Night".into())]),
            "S2 E5 · The Long Night"
        );
        assert_eq!(episode_headline(2, &[(5, " ".into())]), "S2 E5");
        assert_eq!(
            episode_headline(1, &[(1, "A".into()), (2, "B".into()), (8, "H".into())]),
            "S1 E1 to E8"
        );
    }

    #[test]
    fn reminders_follow_the_tracker() {
        let entry = |kind, tmdb, status, remind| LibraryEntry {
            status,
            remind,
            ..LibraryEntry::untracked(kind, tmdb, "T".into(), None, None)
        };
        let library = [
            entry(TitleKind::Tv, 1, TrackStatus::Watching, None),
            entry(TitleKind::Tv, 2, TrackStatus::Watching, Some(false)),
            entry(TitleKind::Movie, 3, TrackStatus::Plan, Some(true)),
            entry(TitleKind::Movie, 4, TrackStatus::Plan, None),
            entry(TitleKind::Tv, 5, TrackStatus::Completed, Some(true)),
        ];
        assert_eq!(
            reminded(&library),
            [(TitleKind::Tv, 1), (TitleKind::Movie, 3)]
        );
    }

    #[tokio::test]
    async fn aired_episodes_and_releases_go_out_once_and_watched_ones_never() {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, ResponseTemplate};
        let server = wiremock::MockServer::start().await;
        let mount = |route: &'static str, body: serde_json::Value| {
            Mock::given(method("GET"))
                .and(path(route))
                .respond_with(ResponseTemplate::new(200).set_body_json(body))
        };
        mount("/tv/1", serde_json::json!({"id": 1, "name": "Show", "status": "Returning Series",
            "last_episode_to_air": {"season_number": 2, "episode_number": 5, "air_date": "2026-12-10"},
            "next_episode_to_air": {"season_number": 2, "episode_number": 6, "air_date": "2026-12-17"}}))
        .mount(&server)
        .await;
        mount(
            "/tv/1/season/2",
            serde_json::json!({"season_number": 2, "episodes": [
                {"episode_number": 3, "air_date": "2026-11-26"},
                {"episode_number": 4, "air_date": "2026-12-09", "name": "Seen"},
                {"episode_number": 5, "air_date": "2026-12-10", "name": "The Long Night"},
                {"episode_number": 6, "air_date": "2026-12-17"}
            ]}),
        )
        .mount(&server)
        .await;
        mount("/movie/3", serde_json::json!({"id": 3, "title": "Movie", "release_date": "2026-11-01",
            "release_dates": {"results": [{"iso_3166_1": "US", "release_dates": [{"type": 3, "release_date": "2026-12-09T00:00:00.000Z"}]}]}}))
        .mount(&server)
        .await;
        let tmdb = Tmdb::for_tests(server.uri(), Some("tok"));
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        for entry in [
            LibraryEntry {
                status: TrackStatus::Watching,
                ..LibraryEntry::untracked(TitleKind::Tv, 1, "Show".into(), None, None)
            },
            LibraryEntry {
                remind: Some(true),
                ..LibraryEntry::untracked(TitleKind::Movie, 3, "Movie".into(), None, None)
            },
        ] {
            store::library_put(&pool, &entry, 1).await.unwrap();
        }
        let seen = TitleId::Episode {
            show: 1,
            season: 2,
            episode: 4,
        };
        store::set_watched(&pool, &[seen], true, 1).await.unwrap();

        let today = day("2026-12-10");
        let mut aired = due(&tmdb, &pool, today).await.unwrap();
        aired.sort_by_key(|a| a.kind);
        assert_eq!(aired.len(), 2);
        assert_eq!(
            (
                aired[0].kind,
                aired[0].headline.as_str(),
                aired[0].show.as_str()
            ),
            (KIND_NEW_EPISODE, "S2 E5 · The Long Night", "Show")
        );
        assert_eq!(
            aired[0].ids,
            [TitleId::Episode {
                show: 1,
                season: 2,
                episode: 5
            }]
        );
        assert_eq!(
            (aired[1].kind, aired[1].ids.as_slice()),
            (KIND_RELEASE, [TitleId::Movie(3)].as_slice())
        );
        assert_eq!(pending(&aired[0]).video_id, "title:e1:2:5");

        let ids: Vec<String> = aired
            .iter()
            .flat_map(|a| a.ids.iter().map(ToString::to_string))
            .collect();
        store::mark_air_notified(&pool, &ids, 1_000).await.unwrap();
        assert!(due(&tmdb, &pool, today).await.unwrap().is_empty());
    }
}

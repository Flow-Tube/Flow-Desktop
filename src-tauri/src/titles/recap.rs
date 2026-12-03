//! The Movies & TV part of Recap (Phase 6, Q11): a month, a year or all time, folded from the
//! dated diary. Genres, people and studios come from the cached details; runtimes from the
//! player's own progress, else TMDB's. Everything is read from this profile; nothing is sent
//! anywhere but the TMDB lookups the details cache makes.

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{Datelike, Local, NaiveDate, TimeZone, Timelike};
use futures_util::StreamExt as _;
use serde::Serialize;
use sqlx::SqlitePool;

use super::id::TitleId;
use super::model::TitleKind;
use super::tmdb::Tmdb;
use super::tracker::TrackStatus;
use crate::db::title_diary::{DiaryEntry, diary_all};
use crate::db::titles::{LibraryEntry, library};
use crate::errors::AppResult;
use crate::recap::summary::{ActivityPattern, RecapPeriod};

const AT_ONCE: usize = 4;
/// Titles and seasons looked up per recap; the rest count without genres, people or runtime.
const MAX_TITLES: usize = 80;
const MAX_SEASONS: usize = 60;
const TOP: usize = 5;
const CAST_PER_TITLE: usize = 5;
/// A rating this far from TMDB's (out of 10) counts as differing.
const DIFFERED_BY: f32 = 1.5;

/// One row of a ranking: a title, a person, a studio or a genre.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ranked {
    /// `title:m603`, `person:6384`, `company:420`, `network:49`; empty for a genre.
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub count: u32,
    /// A second number for the row: minutes, a rating, an episode count.
    pub value: Option<f32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Moment {
    pub title: Ranked,
    pub at: i64,
    /// "S2 E4" for an episode.
    pub season: Option<u32>,
    pub episode: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Binge {
    pub show: Ranked,
    /// Local date, "2026-11-28".
    pub day: String,
    pub episodes: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Differed {
    pub title: Ranked,
    /// Out of 10, as stored.
    pub yours: u8,
    pub tmdb: f32,
}

/// The most watched title, with what the story's opening feature shows of it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Feature {
    /// `count` is its minutes, as in `top_titles`.
    pub title: Ranked,
    /// How many times it was watched: plays of a movie, episodes of a show.
    pub plays: u32,
    pub backdrop: Option<String>,
    /// Its director, or a show's creator.
    pub director: Option<String>,
}

/// An anime watched in the period, with its name as first released.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeTitle {
    /// `count` is its episodes (or plays of a film), `value` its minutes.
    pub title: Ranked,
    /// Only when it differs from the name shown.
    pub original: Option<String>,
}

/// The anime part of the period: Japanese animation, or a show the bundled anime map lists.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnimeRecap {
    pub total_ms: i64,
    pub episodes: u32,
    pub titles: Vec<AnimeTitle>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitlesRecap {
    /// Months with dated watches, "2026-11", newest first, for the period picker.
    pub months: Vec<String>,
    /// Time, days, hours and weekdays, shaped like the rest of Recap so its cards draw it.
    pub activity: ActivityPattern,
    /// The same span before, for the change; `None` for all time.
    pub previous_total_ms: Option<i64>,
    pub movies: u32,
    pub episodes: u32,
    pub shows: u32,
    pub rewatches: u32,
    pub busiest_month: Option<(String, u32)>,
    pub genres: Vec<Ranked>,
    pub actors: Vec<Ranked>,
    pub directors: Vec<Ranked>,
    pub studios: Vec<Ranked>,
    pub top_titles: Vec<Ranked>,
    pub rewatched: Vec<Ranked>,
    pub finished: Vec<Ranked>,
    pub binge: Option<Binge>,
    pub first: Option<Moment>,
    pub last: Option<Moment>,
    /// Your average, out of 10, over the titles rated that watched in the period.
    pub average_rating: Option<f32>,
    pub rated: u32,
    pub top_rated: Vec<Ranked>,
    pub differed: Vec<Differed>,
    pub feature: Option<Feature>,
    /// `None` when nothing watched was anime.
    pub anime: Option<AnimeRecap>,
}

/// What the details say about a movie or a show.
#[derive(Debug, Clone, Default)]
pub struct Facts {
    pub genres: Vec<String>,
    pub cast: Vec<(u64, String, Option<String>)>,
    pub directors: Vec<(u64, String, Option<String>)>,
    pub studios: Vec<(String, String, Option<String>)>,
    pub tmdb_rating: Option<f32>,
    pub movie_min: Option<u32>,
    pub anime: bool,
    pub backdrop: Option<String>,
    pub original_title: String,
}

/// A dated watch, in local time.
#[derive(Debug, Clone)]
pub struct Line {
    pub media: TitleId,
    pub owner: TitleId,
    pub title: String,
    pub poster: Option<String>,
    pub at: i64,
    pub date: NaiveDate,
    pub weekday: usize,
    pub hour: usize,
    pub rewatch: bool,
    pub minutes: u32,
}

fn minutes_ms(minutes: u32) -> i64 {
    i64::from(minutes) * 60_000
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn owner_key(owner: TitleId) -> String {
    owner.to_string()
}

fn title_row(line: &Line, count: u32, value: Option<f32>) -> Ranked {
    Ranked {
        id: owner_key(line.owner),
        name: line.title.clone(),
        image: line.poster.clone(),
        count,
        value,
    }
}

/// The highest counts first, then by name, `TOP` of them.
fn top(mut rows: Vec<Ranked>) -> Vec<Ranked> {
    rows.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
    rows.truncate(TOP);
    rows
}

fn counted<K: std::hash::Hash + Eq + Clone>(
    items: impl Iterator<Item = (K, String, Option<String>)>,
    id: impl Fn(&K) -> String,
) -> Vec<Ranked> {
    let mut rows: HashMap<K, Ranked> = HashMap::new();
    for (key, name, image) in items {
        rows.entry(key.clone())
            .or_insert_with(|| Ranked {
                id: id(&key),
                name,
                image,
                count: 0,
                value: None,
            })
            .count += 1;
    }
    top(rows.into_values().collect())
}

/// The recap of `period` from every dated line, the titles' facts and the tracker rows.
fn fold(
    period: &RecapPeriod,
    all: &[Line],
    facts: &HashMap<TitleId, Facts>,
    tracked: &[LibraryEntry],
) -> TitlesRecap {
    let mut months: Vec<String> = all
        .iter()
        .map(|l| l.date.format("%Y-%m").to_string())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    months.sort_unstable_by(|a, b| b.cmp(a));
    let lines: Vec<&Line> = all
        .iter()
        .filter(|l| period.contains(l.date.year(), l.date.month()))
        .collect();
    let mut recap = TitlesRecap {
        months,
        ..TitlesRecap::default()
    };
    if lines.is_empty() {
        return recap;
    }

    // Each title counts once for its genres, people and studios, however many episodes.
    let owners: Vec<TitleId> = {
        let mut seen = HashSet::new();
        lines
            .iter()
            .map(|l| l.owner)
            .filter(|o| seen.insert(*o))
            .collect()
    };
    time(&mut recap, period, &lines, all);
    taste(&mut recap, &owners, facts);
    habits(&mut recap, period, &lines, tracked);
    ratings(&mut recap, &owners, facts, tracked);
    cinema(&mut recap, &lines, facts);
    recap
}

/// The most watched title's backdrop and director, and the anime part of the period.
fn cinema(recap: &mut TitlesRecap, lines: &[&Line], facts: &HashMap<TitleId, Facts>) {
    let mut by_title: HashMap<TitleId, (&Line, u32, u32)> = HashMap::new();
    for line in lines {
        let entry = by_title.entry(line.owner).or_insert((line, 0, 0));
        entry.1 += line.minutes;
        entry.2 += 1;
    }
    recap.feature = recap.top_titles.first().and_then(|top| {
        let (owner, (_, _, plays)) = by_title.iter().find(|(o, _)| owner_key(**o) == top.id)?;
        let fact = facts.get(owner);
        Some(Feature {
            title: top.clone(),
            plays: *plays,
            backdrop: fact.and_then(|f| f.backdrop.clone()),
            director: fact.and_then(|f| f.directors.first().map(|d| d.1.clone())),
        })
    });

    let mut anime: Vec<(&Line, u32, u32, Option<String>)> = by_title
        .iter()
        .filter_map(|(owner, (line, minutes, plays))| {
            let fact = facts.get(owner).filter(|f| f.anime)?;
            let original = (!fact.original_title.is_empty() && fact.original_title != line.title)
                .then(|| fact.original_title.clone());
            Some((*line, *minutes, *plays, original))
        })
        .collect();
    if anime.is_empty() {
        return;
    }
    anime.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.title.cmp(&b.0.title)));
    #[allow(clippy::cast_precision_loss)]
    let titles = anime
        .iter()
        .take(TOP)
        .map(|(line, minutes, plays, original)| AnimeTitle {
            title: title_row(line, *plays, Some(*minutes as f32)),
            original: original.clone(),
        })
        .collect();
    let anime_owners: HashSet<TitleId> = anime.iter().map(|a| a.0.owner).collect();
    recap.anime = Some(AnimeRecap {
        total_ms: anime.iter().map(|a| minutes_ms(a.1)).sum(),
        episodes: count(
            lines
                .iter()
                .filter(|l| anime_owners.contains(&l.owner))
                .filter(|l| matches!(l.media, TitleId::Episode { .. }))
                .count(),
        ),
        titles,
    });
}

/// Time by day, hour and weekday, the counts, and the busiest month.
fn time(recap: &mut TitlesRecap, period: &RecapPeriod, lines: &[&Line], all: &[Line]) {
    recap.movies = count(
        lines
            .iter()
            .filter(|l| matches!(l.media, TitleId::Movie(_)))
            .count(),
    );
    recap.episodes = count(
        lines
            .iter()
            .filter(|l| matches!(l.media, TitleId::Episode { .. }))
            .count(),
    );
    recap.shows = count(
        lines
            .iter()
            .filter(|l| matches!(l.owner, TitleId::Show(_)))
            .map(|l| l.owner)
            .collect::<HashSet<_>>()
            .len(),
    );
    recap.rewatches = count(lines.iter().filter(|l| l.rewatch).count());
    let mut days: BTreeMap<NaiveDate, i64> = BTreeMap::new();
    let mut hours = vec![0_i64; 24];
    let mut weekdays = vec![0_i64; 7];
    for line in lines {
        *days.entry(line.date).or_default() += minutes_ms(line.minutes);
        hours[line.hour] += 1;
        weekdays[line.weekday] += 1;
    }
    let total = lines.iter().map(|l| minutes_ms(l.minutes)).sum();
    recap.activity = ActivityPattern::new(total, days, hours, weekdays);
    recap.previous_total_ms = period.previous().map(|before| {
        all.iter()
            .filter(|l| before.contains(l.date.year(), l.date.month()))
            .map(|l| minutes_ms(l.minutes))
            .sum()
    });
    let mut per_month: HashMap<String, u32> = HashMap::new();
    for line in lines {
        *per_month
            .entry(line.date.format("%Y-%m").to_string())
            .or_default() += 1;
    }
    recap.busiest_month = per_month
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(&a.0)));
}

/// Genres, actors, directors and studios.
fn taste(recap: &mut TitlesRecap, owners: &[TitleId], facts: &HashMap<TitleId, Facts>) {
    let known = || owners.iter().filter_map(|o| facts.get(o));
    recap.genres = counted(
        known().flat_map(|f| f.genres.iter().map(|g| (g.clone(), g.clone(), None))),
        |_| String::new(),
    );
    recap.actors = counted(known().flat_map(|f| f.cast.iter().cloned()), |id| {
        format!("person:{id}")
    });
    recap.directors = counted(known().flat_map(|f| f.directors.iter().cloned()), |id| {
        format!("person:{id}")
    });
    recap.studios = counted(
        known().flat_map(|f| f.studios.iter().cloned()),
        Clone::clone,
    );
}

/// Most watched and rewatched, shows finished, the longest binge, the first and last watch.
fn habits(
    recap: &mut TitlesRecap,
    period: &RecapPeriod,
    lines: &[&Line],
    tracked: &[LibraryEntry],
) {
    let mut by_title: HashMap<TitleId, (&Line, u32, u32)> = HashMap::new();
    for line in lines {
        let entry = by_title.entry(line.owner).or_insert((line, 0, 0));
        entry.1 += line.minutes;
        entry.2 += u32::from(line.rewatch);
    }
    let top_titles: Vec<Ranked> = by_title
        .values()
        .map(|(line, minutes, _)| title_row(line, *minutes, None))
        .collect();
    recap.top_titles = top(top_titles);
    recap.rewatched = top(by_title
        .values()
        .filter(|(_, _, rewatches)| *rewatches > 0)
        .map(|(line, _, rewatches)| title_row(line, *rewatches, None))
        .collect());

    let in_period = |at: i64| {
        Local
            .timestamp_millis_opt(at)
            .single()
            .is_some_and(|t| period.contains(t.year(), t.month()))
    };
    recap.finished = top(tracked
        .iter()
        .filter(|t| t.kind == TitleKind::Tv && t.status == TrackStatus::Completed)
        .filter(|t| t.finished_at.is_some_and(in_period))
        .map(|t| Ranked {
            id: t.id.clone(),
            name: t.title.clone(),
            image: t.poster.clone(),
            count: 1,
            value: None,
        })
        .collect());

    let mut binges: HashMap<(TitleId, NaiveDate), (&Line, u32)> = HashMap::new();
    for line in lines
        .iter()
        .filter(|l| matches!(l.media, TitleId::Episode { .. }))
    {
        binges.entry((line.owner, line.date)).or_insert((line, 0)).1 += 1;
    }
    recap.binge = binges
        .into_iter()
        .filter(|(_, (_, n))| *n >= 2)
        .max_by(|a, b| a.1.1.cmp(&b.1.1).then_with(|| b.0.1.cmp(&a.0.1)))
        .map(|((_, day), (line, episodes))| Binge {
            show: title_row(line, episodes, None),
            day: day.format("%Y-%m-%d").to_string(),
            episodes,
        });

    let moment = |line: &Line| {
        let (season, episode) = match line.media {
            TitleId::Episode {
                season, episode, ..
            } => (Some(season), Some(episode)),
            _ => (None, None),
        };
        Moment {
            title: title_row(line, 1, None),
            at: line.at,
            season,
            episode,
        }
    };
    recap.first = lines.iter().min_by_key(|l| l.at).map(|l| moment(l));
    recap.last = lines.iter().max_by_key(|l| l.at).map(|l| moment(l));
}

/// Your average, your best, and where you and TMDB differed most.
fn ratings(
    recap: &mut TitlesRecap,
    owners: &[TitleId],
    facts: &HashMap<TitleId, Facts>,
    tracked: &[LibraryEntry],
) {
    let rated: Vec<(&LibraryEntry, u8)> = tracked
        .iter()
        .filter_map(|t| t.rating.map(|r| (t, r)))
        .filter(|(t, _)| owners.iter().any(|o| owner_key(*o) == t.id))
        .collect();
    recap.rated = count(rated.len());
    #[allow(clippy::cast_precision_loss)]
    {
        recap.average_rating = (!rated.is_empty())
            .then(|| rated.iter().map(|(_, r)| f32::from(*r)).sum::<f32>() / rated.len() as f32);
    }
    let row = |t: &LibraryEntry, count: u32, value: Option<f32>| Ranked {
        id: t.id.clone(),
        name: t.title.clone(),
        image: t.poster.clone(),
        count,
        value,
    };
    let mut best: Vec<&(&LibraryEntry, u8)> = rated.iter().collect();
    best.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.title.cmp(&b.0.title)));
    recap.top_rated = best
        .iter()
        .take(TOP)
        .map(|(t, r)| row(t, u32::from(*r), Some(f32::from(*r))))
        .collect();
    let mut differed: Vec<Differed> = rated
        .iter()
        .filter_map(|(t, r)| {
            let owner = TitleId::parse(&t.id)?;
            let tmdb = facts.get(&owner)?.tmdb_rating?;
            ((f32::from(*r) - tmdb).abs() >= DIFFERED_BY).then(|| Differed {
                title: row(t, 1, None),
                yours: *r,
                tmdb,
            })
        })
        .collect();
    differed.sort_by(|a, b| {
        let gap = |d: &Differed| (f32::from(d.yours) - d.tmdb).abs();
        gap(b).total_cmp(&gap(a))
    });
    differed.truncate(3);
    recap.differed = differed;
}

fn owner_of(media: TitleId) -> TitleId {
    match media {
        TitleId::Episode { show, .. } => TitleId::Show(show),
        other => other,
    }
}

async fn facts_of(tmdb: &Tmdb, pool: &SqlitePool, owner: TitleId) -> Option<Facts> {
    let person =
        |id: u64, name: &str, profile: &Option<String>| (id, name.to_string(), profile.clone());
    let company = |prefix: &str, c: &super::extras::Company| {
        (format!("{prefix}:{}", c.id), c.name.clone(), c.logo.clone())
    };
    match owner {
        TitleId::Movie(id) => {
            let movie = tmdb.movie(pool, id).await.ok()?;
            Some(Facts {
                genres: movie.genres,
                cast: movie
                    .extras
                    .cast
                    .iter()
                    .take(CAST_PER_TITLE)
                    .map(|c| person(c.id, &c.name, &c.profile))
                    .collect(),
                directors: movie
                    .extras
                    .crew
                    .iter()
                    .filter(|c| c.job == "Director")
                    .map(|c| person(c.id, &c.name, &c.profile))
                    .collect(),
                studios: movie
                    .extras
                    .companies
                    .iter()
                    .map(|c| company("company", c))
                    .collect(),
                tmdb_rating: movie.summary.rating,
                movie_min: movie.runtime_min,
                anime: movie.anime,
                backdrop: movie.summary.backdrop,
                original_title: movie.summary.original_title,
            })
        }
        TitleId::Show(id) => {
            let show = tmdb.show(pool, id).await.ok()?;
            Some(Facts {
                genres: show.genres,
                cast: show
                    .extras
                    .cast
                    .iter()
                    .take(CAST_PER_TITLE)
                    .map(|c| person(c.id, &c.name, &c.profile))
                    .collect(),
                directors: show
                    .extras
                    .crew
                    .iter()
                    .filter(|c| c.job == "Creator")
                    .map(|c| person(c.id, &c.name, &c.profile))
                    .collect(),
                studios: show
                    .extras
                    .networks
                    .iter()
                    .map(|c| company("network", c))
                    .chain(show.extras.companies.iter().map(|c| company("company", c)))
                    .collect(),
                tmdb_rating: show.summary.rating,
                movie_min: None,
                anime: show.anime
                    || show
                        .tvdb
                        .is_some_and(|tvdb| super::anime::first_anilist(tvdb).is_some()),
                backdrop: show.summary.backdrop,
                original_title: show.summary.original_title,
            })
        }
        TitleId::Episode { .. } => None,
    }
}

/// Episode runtimes for the seasons watched, by episode id.
async fn episode_minutes(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    seasons: Vec<(u64, u32)>,
) -> HashMap<String, u32> {
    let found: Vec<Vec<(String, u32)>> =
        futures_util::stream::iter(seasons.into_iter().take(MAX_SEASONS))
            .map(|(show, season)| async move {
                tmdb.season(pool, show, season)
                    .await
                    .map(|s| {
                        s.episodes
                            .into_iter()
                            .filter_map(|e| Some((e.id, e.runtime_min?)))
                            .collect()
                    })
                    .unwrap_or_default()
            })
            .buffer_unordered(AT_ONCE)
            .collect()
            .await;
    found.into_iter().flatten().collect()
}

/// The Movies & TV recap of `period` ("2026-11", "2026" or "all").
pub async fn recap(tmdb: &Tmdb, pool: &SqlitePool, period: &RecapPeriod) -> AppResult<TitlesRecap> {
    let diary: Vec<DiaryEntry> = diary_all(pool).await?;
    let played: HashMap<String, i64> = sqlx::query_as::<_, (String, i64)>(
        "SELECT media_id, duration_ms FROM title_progress WHERE duration_ms > 0",
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .collect();
    let dated: Vec<(&DiaryEntry, TitleId, chrono::DateTime<Local>)> = diary
        .iter()
        .filter_map(|e| {
            let at = Local.timestamp_millis_opt(e.watched_at?).single()?;
            Some((e, TitleId::parse(&e.media_id)?, at))
        })
        .filter(|(e, _, _)| e.episodes.is_none())
        .collect();
    let in_period: Vec<&(&DiaryEntry, TitleId, chrono::DateTime<Local>)> = dated
        .iter()
        .filter(|(_, _, at)| period.contains(at.year(), at.month()))
        .collect();

    let owners: Vec<TitleId> = {
        let mut seen = HashSet::new();
        in_period
            .iter()
            .map(|(_, m, _)| owner_of(*m))
            .filter(|o| seen.insert(*o))
            .collect()
    };
    let facts: HashMap<TitleId, Facts> =
        futures_util::stream::iter(owners.into_iter().take(MAX_TITLES))
            .map(|owner| async move { facts_of(tmdb, pool, owner).await.map(|f| (owner, f)) })
            .buffer_unordered(AT_ONCE)
            .filter_map(|f| async move { f })
            .collect()
            .await;
    let seasons: Vec<(u64, u32)> = {
        let mut seen = HashSet::new();
        in_period
            .iter()
            .filter(|(e, _, _)| !played.contains_key(&e.media_id))
            .filter_map(|(_, m, _)| match m {
                TitleId::Episode { show, season, .. } => Some((*show, *season)),
                _ => None,
            })
            .filter(|s| seen.insert(*s))
            .collect()
    };
    let episode_min = episode_minutes(tmdb, pool, seasons).await;

    let lines: Vec<Line> = dated
        .iter()
        .map(|(e, media, at)| {
            let from_player = played
                .get(&e.media_id)
                .and_then(|ms| u32::try_from(ms / 60_000).ok());
            let minutes = from_player
                .or_else(|| match media {
                    TitleId::Movie(_) => facts.get(media).and_then(|f| f.movie_min),
                    _ => episode_min.get(&e.media_id).copied(),
                })
                .unwrap_or(0);
            Line {
                media: *media,
                owner: owner_of(*media),
                title: e.title.clone(),
                poster: e.poster.clone(),
                at: at.timestamp_millis(),
                date: at.date_naive(),
                weekday: at.weekday().num_days_from_monday() as usize,
                hour: at.hour() as usize,
                rewatch: e.rewatch,
                minutes,
            }
        })
        .collect();
    Ok(fold(period, &lines, &facts, &library(pool).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(media: TitleId, title: &str, day: &str, minutes: u32, rewatch: bool) -> Line {
        let date = NaiveDate::parse_from_str(day, "%Y-%m-%d").unwrap();
        Line {
            media,
            owner: owner_of(media),
            title: title.into(),
            poster: None,
            at: date
                .and_hms_opt(20, 0, 0)
                .unwrap()
                .and_utc()
                .timestamp_millis(),
            date,
            weekday: date.weekday().num_days_from_monday() as usize,
            hour: 20,
            rewatch,
            minutes,
        }
    }

    fn episode(show: u64, episode: u32) -> TitleId {
        TitleId::Episode {
            show,
            season: 1,
            episode,
        }
    }

    #[test]
    fn a_year_counts_its_own_watches_and_finds_the_binge() {
        let lines = [
            line(TitleId::Movie(603), "The Matrix", "2026-03-06", 136, false),
            line(TitleId::Movie(603), "The Matrix", "2026-11-20", 136, true),
            line(episode(1396, 1), "Breaking Bad", "2026-11-21", 58, false),
            line(episode(1396, 2), "Breaking Bad", "2026-11-21", 48, false),
            line(episode(1396, 3), "Breaking Bad", "2026-11-21", 48, false),
            line(
                TitleId::Movie(155),
                "The Dark Knight",
                "2025-12-31",
                152,
                false,
            ),
        ];
        let mut facts = HashMap::new();
        facts.insert(
            TitleId::Movie(603),
            Facts {
                genres: vec!["Action".into(), "Science Fiction".into()],
                cast: vec![(6384, "Keanu Reeves".into(), None)],
                tmdb_rating: Some(8.2),
                ..Facts::default()
            },
        );
        facts.insert(
            TitleId::Show(1396),
            Facts {
                genres: vec!["Drama".into(), "Action".into()],
                ..Facts::default()
            },
        );
        let mut rated =
            LibraryEntry::untracked(TitleKind::Movie, 603, "The Matrix".into(), Some(1999), None);
        rated.rating = Some(4);
        let recap = fold(&RecapPeriod::Year(2026), &lines, &facts, &[rated]);

        assert_eq!(recap.months, ["2026-11", "2026-03", "2025-12"]);
        assert_eq!(
            (
                recap.movies,
                recap.episodes,
                recap.shows,
                recap.rewatches,
                recap.activity.active_days
            ),
            (2, 3, 1, 1, 3)
        );
        assert_eq!(recap.activity.total_ms, (136 * 2 + 58 + 48 * 2) * 60_000);
        assert_eq!(recap.previous_total_ms, Some(152 * 60_000));
        assert_eq!(recap.activity.hour_counts[20], 5);
        assert_eq!(recap.busiest_month, Some(("2026-11".to_string(), 4)));
        assert_eq!(
            recap.activity.busiest_day,
            Some(("2026-11-21".to_string(), (58 + 96) * 60_000))
        );
        assert_eq!(
            (recap.genres[0].name.as_str(), recap.genres[0].count),
            ("Action", 2)
        );
        assert_eq!(recap.actors[0].id, "person:6384");
        assert_eq!(recap.rewatched[0].id, "title:m603");
        let binge = recap.binge.unwrap();
        assert_eq!(
            (binge.show.id.as_str(), binge.day.as_str(), binge.episodes),
            ("title:t1396", "2026-11-21", 3)
        );
        assert_eq!(recap.first.unwrap().title.id, "title:m603");
        assert_eq!(recap.last.unwrap().episode, Some(3));
        assert_eq!(recap.average_rating, Some(4.0));
        assert!((recap.differed[0].tmdb - 8.2).abs() < 1e-6);

        let empty = fold(&RecapPeriod::Month(2026, 1), &lines, &facts, &[]);
        assert_eq!(empty.months.len(), 3);
        assert_eq!(empty.activity.total_ms, 0);
        assert!(empty.first.is_none());
        assert!(empty.feature.is_none() && empty.anime.is_none());
    }

    #[test]
    fn the_feature_is_the_most_watched_title_and_anime_counts_apart() {
        let lines = [
            line(episode(1429, 1), "Attack on Titan", "2026-11-02", 24, false),
            line(episode(1429, 2), "Attack on Titan", "2026-11-03", 24, false),
            line(episode(1429, 3), "Attack on Titan", "2026-11-04", 24, false),
            line(
                TitleId::Movie(129),
                "Spirited Away",
                "2026-11-05",
                125,
                false,
            ),
            line(TitleId::Movie(603), "The Matrix", "2026-11-06", 136, false),
            line(TitleId::Movie(603), "The Matrix", "2026-11-07", 136, true),
        ];
        let mut facts = HashMap::new();
        facts.insert(
            TitleId::Movie(603),
            Facts {
                directors: vec![(9339, "Lana Wachowski".into(), None)],
                backdrop: Some("https://image.tmdb.org/t/p/w1280/matrix.jpg".into()),
                original_title: "The Matrix".into(),
                ..Facts::default()
            },
        );
        facts.insert(
            TitleId::Show(1429),
            Facts {
                anime: true,
                original_title: "進撃の巨人".into(),
                ..Facts::default()
            },
        );
        facts.insert(
            TitleId::Movie(129),
            Facts {
                anime: true,
                original_title: "Spirited Away".into(),
                ..Facts::default()
            },
        );
        let recap = fold(&RecapPeriod::Month(2026, 11), &lines, &facts, &[]);

        let feature = recap.feature.unwrap();
        assert_eq!(
            (
                feature.title.id.as_str(),
                feature.plays,
                feature.director.as_deref()
            ),
            ("title:m603", 2, Some("Lana Wachowski"))
        );
        assert!(feature.backdrop.is_some());
        let anime = recap.anime.unwrap();
        assert_eq!((anime.total_ms, anime.episodes), ((72 + 125) * 60_000, 3));
        assert_eq!(anime.titles[0].title.id, "title:m129");
        assert_eq!(anime.titles[0].original, None);
        assert_eq!(
            (
                anime.titles[1].title.count,
                anime.titles[1].original.as_deref()
            ),
            (3, Some("進撃の巨人"))
        );
    }
}

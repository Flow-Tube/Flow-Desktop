//! JSON exports that carry each title's ids: Trakt's backup ZIP (one JSON file per kind of data:
//! watched, history, ratings, watchlist) and Simkl's JSON backup (`movies`, `shows` and `anime`
//! arrays with a status per title). Neither app documents its file layout, so both are read by
//! shape rather than by exact file names.

use serde_json::Value;

use super::super::tracker::TrackStatus;
use super::{
    Entries, EpisodeWatch, Ids, ImportRow, ImportSource, Parsed, RowKind, Watch, base_name,
    date_ms, rating10, year_of,
};
use crate::errors::AppResult;

fn number(value: &Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| value.as_str().and_then(|s| s.trim().parse().ok()))
        .filter(|n| *n > 0)
}

fn ids_of(media: &Value) -> Ids {
    let ids = &media["ids"];
    Ids {
        tmdb: number(&ids["tmdb"]),
        imdb: ids["imdb"]
            .as_str()
            .filter(|s| s.starts_with("tt"))
            .map(str::to_string),
        tvdb: number(&ids["tvdb"]),
        mal: number(&ids["mal"]),
        anilist: number(&ids["anilist"]),
    }
}

fn row_of(kind: RowKind, media: &Value) -> Option<ImportRow> {
    let title = media["title"].as_str()?.trim();
    if title.is_empty() {
        return None;
    }
    let year = media["year"]
        .as_u64()
        .and_then(|y| u16::try_from(y).ok())
        .or_else(|| media["year"].as_str().and_then(year_of));
    let mut row = ImportRow::kind_of(kind, title, year);
    row.ids = ids_of(media);
    Some(row)
}

/// The item's own time: when it was watched, rated or listed.
fn when(item: &Value) -> Option<i64> {
    ["watched_at", "last_watched_at", "rated_at", "listed_at"]
        .iter()
        .find_map(|k| item[*k].as_str().and_then(date_ms))
}

fn rating(item: &Value) -> Option<u8> {
    item["rating"]
        .as_f64()
        .or_else(|| item["user_rating"].as_f64())
        .and_then(rating10)
}

/// `seasons: [{number, episodes: [{number, watched_at | last_watched_at}]}]`.
fn seasons(item: &Value, dated: bool) -> Vec<EpisodeWatch> {
    let mut out = Vec::new();
    for season in item["seasons"].as_array().into_iter().flatten() {
        let Some(s) = season["number"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
        else {
            continue;
        };
        for episode in season["episodes"].as_array().into_iter().flatten() {
            if let Some(e) = number(&episode["number"]).and_then(|n| u32::try_from(n).ok()) {
                out.push(EpisodeWatch {
                    season: s,
                    episode: e,
                    at: if dated { when(episode) } else { None },
                    rating: None,
                });
            }
        }
    }
    out
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TraktFile {
    Watched,
    History,
    Ratings,
    Watchlist,
}

fn trakt_file(name: &str) -> Option<TraktFile> {
    let name = name.to_ascii_lowercase();
    if name.contains("watchlist") {
        Some(TraktFile::Watchlist)
    } else if name.contains("history") {
        Some(TraktFile::History)
    } else if name.contains("rating") {
        Some(TraktFile::Ratings)
    } else if name.contains("watched") {
        Some(TraktFile::Watched)
    } else {
        None
    }
}

/// One element of a Trakt file as a row: a movie, a show, or a show with one episode.
fn trakt_item(item: &Value, file: TraktFile, has_history: bool) -> Option<ImportRow> {
    let at = when(item);
    if !item["movie"].is_null() {
        let mut row = row_of(RowKind::Movie, &item["movie"])?;
        match file {
            TraktFile::Watchlist => row.watchlist = true,
            TraktFile::Ratings => {
                row.rating = rating(item);
                row.watched = true;
            }
            TraktFile::History => row.watches.push(Watch {
                at,
                rewatch: false,
                rating: None,
                note: None,
            }),
            // With a history file the dates come from there; this only says it was seen.
            TraktFile::Watched if has_history => row.watched = true,
            TraktFile::Watched => {
                row.watched = true;
                row.watches.push(Watch {
                    at,
                    rewatch: false,
                    rating: None,
                    note: None,
                });
            }
        }
        return Some(row);
    }
    if item["show"].is_null() {
        return None;
    }
    let mut row = row_of(RowKind::Show, &item["show"])?;
    let episode = &item["episode"];
    if !episode.is_null() {
        let season = episode["season"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())?;
        let number = number(&episode["number"]).and_then(|n| u32::try_from(n).ok())?;
        row.episodes.push(EpisodeWatch {
            season,
            episode: number,
            at: (file == TraktFile::History).then_some(at).flatten(),
            rating: (file == TraktFile::Ratings).then(|| rating(item)).flatten(),
        });
        return Some(row);
    }
    match file {
        TraktFile::Watchlist => row.watchlist = true,
        TraktFile::Ratings => row.rating = rating(item),
        TraktFile::Watched => row.episodes = seasons(item, !has_history),
        TraktFile::History => {}
    }
    Some(row)
}

fn simkl_status(text: &str) -> Option<TrackStatus> {
    match text {
        "watching" => Some(TrackStatus::Watching),
        "plantowatch" => Some(TrackStatus::Plan),
        "hold" => Some(TrackStatus::Paused),
        "completed" => Some(TrackStatus::Completed),
        "dropped" | "notinteresting" => Some(TrackStatus::Dropped),
        _ => None,
    }
}

fn simkl_item(item: &Value, group: &str) -> Option<ImportRow> {
    let (kind, media) = match group {
        "movies" => (RowKind::Movie, &item["movie"]),
        "anime" => (
            RowKind::Anime {
                movie: item["anime_type"].as_str() == Some("movie"),
            },
            &item["show"],
        ),
        _ => (RowKind::Show, &item["show"]),
    };
    let mut row = row_of(kind, media)?;
    row.status = item["status"].as_str().and_then(simkl_status);
    row.rating = rating(item);
    row.watchlist = row.status == Some(TrackStatus::Plan);
    let last = when(item);
    match kind {
        RowKind::Movie => {
            if row.status == Some(TrackStatus::Completed) {
                row.watched = true;
                row.watches.push(Watch {
                    at: last,
                    rewatch: false,
                    rating: row.rating,
                    note: None,
                });
            }
        }
        RowKind::Anime { .. } => {
            let listed = seasons(item, false).len();
            row.anime_watched = number(&item["watched_episodes_count"])
                .and_then(|n| u32::try_from(n).ok())
                .or_else(|| u32::try_from(listed).ok().filter(|n| *n > 0));
        }
        _ => row.episodes = seasons(item, true),
    }
    Some(row)
}

/// The same title from several files is one row.
fn add(rows: &mut Vec<ImportRow>, row: ImportRow) {
    let same = |r: &ImportRow| {
        r.kind == row.kind
            && ((r.ids.tmdb.is_some() && r.ids.tmdb == row.ids.tmdb)
                || (r.ids.imdb.is_some() && r.ids.imdb == row.ids.imdb)
                || (r.ids.tmdb.is_none() && r.ids.imdb.is_none() && r.title == row.title))
    };
    if let Some(found) = rows.iter_mut().find(|r| same(r)) {
        found.rating = found.rating.or(row.rating);
        found.status = found.status.or(row.status);
        found.watched |= row.watched;
        found.watchlist |= row.watchlist;
        found.watches.extend(row.watches);
        for episode in row.episodes {
            if let Some(kept) = found
                .episodes
                .iter_mut()
                .find(|e| e.season == episode.season && e.episode == episode.episode)
            {
                kept.at = kept.at.or(episode.at);
                kept.rating = kept.rating.or(episode.rating);
            } else {
                found.episodes.push(episode);
            }
        }
    } else {
        rows.push(row);
    }
}

/// A Trakt or Simkl export, or `None` when the files are neither.
pub fn read(entries: &Entries) -> AppResult<Option<Parsed>> {
    let json: Vec<(&str, Value)> = entries
        .0
        .iter()
        .filter(|(name, _)| name.to_ascii_lowercase().ends_with(".json"))
        .filter_map(|(name, text)| Some((name.as_str(), serde_json::from_str(text).ok()?)))
        .collect();
    // Simkl: one object with movies, shows and anime arrays.
    if let Some((_, simkl)) = json.iter().find(|(_, v)| {
        v.is_object()
            && ["movies", "shows", "anime"]
                .iter()
                .any(|k| v[*k].is_array())
    }) {
        let mut rows = Vec::new();
        for group in ["movies", "shows", "anime"] {
            for item in simkl[group].as_array().into_iter().flatten() {
                if let Some(row) = simkl_item(item, group) {
                    add(&mut rows, row);
                }
            }
        }
        return Ok(Some(Parsed {
            source: ImportSource::Simkl,
            rows,
            notes: Vec::new(),
        }));
    }
    let traktish = |v: &Value| {
        v.as_array().is_some_and(|items| {
            items
                .iter()
                .any(|i| !i["movie"]["ids"].is_null() || !i["show"]["ids"].is_null())
        })
    };
    if !json.iter().any(|(_, v)| traktish(v)) {
        return Ok(None);
    }
    let has_history = json
        .iter()
        .any(|(name, v)| trakt_file(base_name(name)) == Some(TraktFile::History) && traktish(v));
    let mut rows = Vec::new();
    let mut skipped = false;
    for (name, value) in &json {
        let Some(file) = trakt_file(base_name(name)) else {
            skipped |= traktish(value) || name.to_ascii_lowercase().contains("list");
            continue;
        };
        for item in value.as_array().into_iter().flatten() {
            if let Some(row) = trakt_item(item, file, has_history) {
                add(&mut rows, row);
            }
        }
    }
    let notes = if skipped {
        vec!["Trakt lists and collections weren't read".to_string()]
    } else {
        Vec::new()
    };
    Ok(Some(Parsed {
        source: ImportSource::Trakt,
        rows,
        notes,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matrix() -> &'static str {
        r#"{"title":"The Matrix","year":1999,"ids":{"trakt":481,"slug":"the-matrix-1999","imdb":"tt0133093","tmdb":603}}"#
    }

    fn bb() -> &'static str {
        r#"{"title":"Breaking Bad","year":2008,"ids":{"trakt":1388,"tvdb":81189,"imdb":"tt0903747","tmdb":1396}}"#
    }

    #[test]
    fn trakt_files_join_into_titles_with_dates() {
        let entries = Entries(vec![
            ("watched-movies.json".into(), format!(r#"[{{"plays":2,"last_watched_at":"2020-01-01T10:00:00.000Z","movie":{}}}]"#, matrix())),
            ("history-1.json".into(), format!(
                r#"[{{"id":1,"watched_at":"2019-05-01T20:00:00.000Z","action":"watch","type":"movie","movie":{m}}},
                   {{"id":2,"watched_at":"2021-02-02T21:00:00.000Z","action":"watch","type":"episode","episode":{{"season":1,"number":2,"ids":{{}}}},"show":{s}}}]"#,
                m = matrix(), s = bb())),
            ("watched-shows.json".into(), format!(
                r#"[{{"show":{},"seasons":[{{"number":1,"episodes":[{{"number":1,"plays":1,"last_watched_at":"2021-02-01T21:00:00.000Z"}},{{"number":2,"plays":1}}]}}]}}]"#, bb())),
            ("ratings-episodes.json".into(), format!(r#"[{{"rated_at":"2021-02-03T00:00:00.000Z","rating":9,"type":"episode","episode":{{"season":1,"number":1}},"show":{}}}]"#, bb())),
            ("watchlist-movies.json".into(), r#"[{"listed_at":"2022-01-01T00:00:00.000Z","type":"movie","movie":{"title":"Dune","year":2021,"ids":{"tmdb":438631}}}]"#.into()),
            ("lists-lists.json".into(), r#"[{"name":"Faves","ids":{"trakt":1}}]"#.into()),
        ]);
        let parsed = read(&entries).unwrap().unwrap();
        assert_eq!(parsed.source, ImportSource::Trakt);
        assert_eq!(parsed.notes.len(), 1);
        let movie = parsed
            .rows
            .iter()
            .find(|r| r.ids.tmdb == Some(603))
            .unwrap();
        assert!(movie.watched);
        assert_eq!(
            movie.watches.len(),
            1,
            "dates come from history when it exists"
        );
        assert_eq!(movie.ids.imdb.as_deref(), Some("tt0133093"));
        let show = parsed
            .rows
            .iter()
            .find(|r| r.ids.tmdb == Some(1396))
            .unwrap();
        assert_eq!(show.episodes.len(), 2);
        let pilot = show.episodes.iter().find(|e| e.episode == 1).unwrap();
        assert_eq!(pilot.rating, Some(9));
        assert!(
            pilot.at.is_none(),
            "watched-shows dates are not used next to history"
        );
        assert!(
            show.episodes
                .iter()
                .find(|e| e.episode == 2)
                .unwrap()
                .at
                .is_some()
        );
        assert!(
            parsed
                .rows
                .iter()
                .find(|r| r.ids.tmdb == Some(438_631))
                .unwrap()
                .watchlist
        );
    }

    #[test]
    fn simkl_statuses_episodes_and_anime() {
        let text = format!(
            r#"{{"movies":[{{"status":"completed","user_rating":8,"last_watched_at":"2020-02-02T00:00:00Z","movie":{m}}}],
                "shows":[{{"status":"watching","show":{s},"seasons":[{{"number":1,"episodes":[{{"number":1,"watched_at":"2021-01-01T00:00:00Z"}}]}}]}}],
                "anime":[{{"status":"hold","anime_type":"tv","watched_episodes_count":5,"show":{{"title":"Frieren","year":2023,"ids":{{"mal":52991,"anilist":154587}}}}}}]}}"#,
            m = matrix(),
            s = bb()
        );
        let parsed = read(&Entries(vec![("simkl.json".into(), text)]))
            .unwrap()
            .unwrap();
        assert_eq!(parsed.source, ImportSource::Simkl);
        let movie = &parsed.rows[0];
        assert_eq!(movie.status, Some(TrackStatus::Completed));
        assert_eq!(movie.rating, Some(8));
        assert_eq!(movie.watches.len(), 1);
        let show = &parsed.rows[1];
        assert_eq!(show.status, Some(TrackStatus::Watching));
        assert_eq!(show.episodes[0].season, 1);
        let anime = &parsed.rows[2];
        assert_eq!(anime.kind, Some(RowKind::Anime { movie: false }));
        assert_eq!(anime.status, Some(TrackStatus::Paused));
        assert_eq!(anime.anime_watched, Some(5));
        assert_eq!(anime.ids.mal, Some(52991));
    }

    #[test]
    fn other_json_is_not_claimed() {
        let entries = Entries(vec![("x.json".into(), r#"[{"a":1}]"#.into())]);
        assert!(read(&entries).unwrap().is_none());
    }
}

//! `MyAnimeList`'s list export (XML, often gzipped), which `AniList` also writes. Each `<anime>` is
//! one `MyAnimeList` entry: a cour, a film or a special, found on TMDB through `AniList`.

use quick_xml::Reader;
use quick_xml::events::Event;

use super::super::tracker::TrackStatus;
use super::{Entries, ImportRow, ImportSource, Parsed, RowKind, date_ms, rating10};
use crate::errors::{AppError, AppResult};

fn status(text: &str) -> Option<TrackStatus> {
    match text.trim().to_ascii_lowercase().as_str() {
        "watching" | "1" => Some(TrackStatus::Watching),
        "completed" | "2" => Some(TrackStatus::Completed),
        "on-hold" | "on hold" | "3" => Some(TrackStatus::Paused),
        "dropped" | "4" => Some(TrackStatus::Dropped),
        "plan to watch" | "6" => Some(TrackStatus::Plan),
        _ => None,
    }
}

fn row_of(fields: &[(String, String)]) -> Option<ImportRow> {
    let get = |name: &str| {
        fields
            .iter()
            .find(|(k, _)| k == name)
            .map_or("", |(_, v)| v.trim())
    };
    let mal: u64 = get("series_animedb_id").parse().ok().filter(|id| *id > 0)?;
    let movie = get("series_type").eq_ignore_ascii_case("movie");
    let mut row = ImportRow::kind_of(RowKind::Anime { movie }, get("series_title"), None);
    row.ids.mal = Some(mal);
    row.status = status(get("my_status"));
    row.rating = get("my_score").parse::<f64>().ok().and_then(rating10);
    row.anime_watched = get("my_watched_episodes").parse().ok().filter(|n| *n > 0);
    row.started_at = date_ms(get("my_start_date"));
    row.finished_at = date_ms(get("my_finish_date"));
    row.rewatches = get("my_times_watched").parse().ok().filter(|n| *n > 0);
    let comments = get("my_comments");
    row.notes = (!comments.is_empty()).then(|| comments.to_string());
    row.watchlist = row.status == Some(TrackStatus::Plan);
    if movie && row.status == Some(TrackStatus::Completed) {
        row.watched = true;
    }
    Some(row)
}

pub fn read(entries: &Entries) -> AppResult<Parsed> {
    let mut rows = Vec::new();
    for (_, text) in &entries.0 {
        if !text.contains("<myanimelist>") {
            continue;
        }
        let mut reader = Reader::from_str(text);
        let mut in_anime = false;
        let mut field: Option<String> = None;
        let mut value = String::new();
        let mut fields: Vec<(String, String)> = Vec::new();
        loop {
            match reader.read_event() {
                Ok(Event::Start(tag)) => {
                    let name = tag.name().as_ref().to_string();
                    if name == "anime" {
                        in_anime = true;
                        fields.clear();
                    } else if in_anime {
                        field = Some(name);
                        value.clear();
                    }
                }
                Ok(Event::Text(text)) if field.is_some() => value.push_str(&text.into_inner()),
                Ok(Event::CData(data)) if field.is_some() => {
                    value.push_str(&data.into_inner());
                }
                // Entities arrive on their own: `&amp;` between two pieces of text.
                Ok(Event::GeneralRef(entity)) if field.is_some() => {
                    if let Ok(Some(c)) = entity.resolve_char_ref() {
                        value.push(c);
                    } else {
                        value.push_str(match entity.into_inner().as_ref() {
                            "amp" => "&",
                            "lt" => "<",
                            "gt" => ">",
                            "quot" => "\"",
                            "apos" => "'",
                            _ => "",
                        });
                    }
                }
                Ok(Event::End(tag)) => {
                    if tag.name().as_ref() == "anime" {
                        in_anime = false;
                        rows.extend(row_of(&fields));
                    } else if let Some(name) = field.take() {
                        fields.push((name, std::mem::take(&mut value)));
                    }
                }
                Ok(Event::Eof) => break,
                Err(_) => {
                    return Err(AppError::Validation(
                        "That MyAnimeList file is damaged".into(),
                    ));
                }
                _ => {}
            }
        }
    }
    Ok(Parsed {
        source: ImportSource::Mal,
        rows,
        notes: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entries_with_status_score_and_episodes() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8" ?>
<myanimelist>
  <myinfo><user_name>me</user_name></myinfo>
  <anime>
    <series_animedb_id>1</series_animedb_id>
    <series_title><![CDATA[Cowboy Bebop]]></series_title>
    <series_type>TV</series_type>
    <series_episodes>26</series_episodes>
    <my_watched_episodes>26</my_watched_episodes>
    <my_start_date>2019-01-05</my_start_date>
    <my_finish_date>2019-02-01</my_finish_date>
    <my_score>9</my_score>
    <my_status>Completed</my_status>
    <my_times_watched>1</my_times_watched>
    <my_comments><![CDATA[See you, space cowboy]]></my_comments>
  </anime>
  <anime>
    <series_animedb_id>199</series_animedb_id>
    <series_title>Spirited Away &amp; more</series_title>
    <series_type>Movie</series_type>
    <my_watched_episodes>0</my_watched_episodes>
    <my_start_date>0000-00-00</my_start_date>
    <my_score>0</my_score>
    <my_status>Plan to Watch</my_status>
  </anime>
</myanimelist>"#;
        let parsed = read(&Entries(vec![("animelist.xml".into(), xml.into())])).unwrap();
        assert_eq!(parsed.rows.len(), 2);
        let bebop = &parsed.rows[0];
        assert_eq!(bebop.title, "Cowboy Bebop");
        assert_eq!(bebop.ids.mal, Some(1));
        assert_eq!(bebop.kind, Some(RowKind::Anime { movie: false }));
        assert_eq!(bebop.status, Some(TrackStatus::Completed));
        assert_eq!(bebop.rating, Some(9));
        assert_eq!(bebop.anime_watched, Some(26));
        assert_eq!(bebop.rewatches, Some(1));
        assert_eq!(bebop.notes.as_deref(), Some("See you, space cowboy"));
        assert!(bebop.finished_at.is_some());
        let film = &parsed.rows[1];
        assert_eq!(film.title, "Spirited Away & more");
        assert_eq!(film.kind, Some(RowKind::Anime { movie: true }));
        assert!(film.watchlist && film.rating.is_none() && film.started_at.is_none());
    }
}

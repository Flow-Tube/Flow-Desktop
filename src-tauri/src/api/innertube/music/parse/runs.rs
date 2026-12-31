//! Text / `runs` helpers and byline (artist/album/duration) splitting.

pub use crate::api::innertube::json::duration::parse_duration;
use serde_json::Value;

use super::endpoint::{browse_id, page_type};
use crate::models::music::{Album, Artist};

/// Concatenate every `runs[].text`, or fall back to `simpleText`.
#[must_use]
pub fn runs_text(v: &Value) -> Option<String> {
    if let Some(arr) = v["runs"].as_array() {
        let joined: String = arr.iter().filter_map(|r| r["text"].as_str()).collect();
        if !joined.is_empty() {
            return Some(joined);
        }
    }
    v["simpleText"].as_str().map(ToOwned::to_owned)
}

/// First run's text (or `simpleText`).
#[must_use]
pub fn first_run(v: &Value) -> Option<String> {
    v["runs"][0]["text"]
        .as_str()
        .or_else(|| v["simpleText"].as_str())
        .map(ToOwned::to_owned)
}

/// Text of a `musicResponsiveListItemRenderer` flex column (index `col`).
#[must_use]
pub fn flex_text(r: &Value, col: usize) -> Option<String> {
    first_run(&r["flexColumns"][col]["musicResponsiveListItemFlexColumnRenderer"]["text"])
}

/// Parse a `m:ss` / `h:mm:ss` duration string into seconds.
#[must_use]
/// A run that is a `•`/separator/whitespace and should be skipped.
fn is_separator(text: &str) -> bool {
    let t = text.trim();
    t.is_empty() || t == "•" || t == "·" || t == "&" || t == ","
}

/// Whether a run looks like a bare duration (`3:45`).
fn looks_like_duration(text: &str) -> bool {
    let t = text.trim();
    t.contains(':') && t.chars().all(|c| c.is_ascii_digit() || c == ':')
}

/// The parts of a byline between its `•` separators.
fn byline_parts(runs: &[Value]) -> impl Iterator<Item = &[Value]> {
    runs.split(|run| matches!(run["text"].as_str().map(str::trim), Some("•" | "·")))
        .filter(|part| !part.is_empty())
}

/// A byline part as text, when it is one run that links nowhere and holds a number
/// that is neither a length nor a year.
fn figure(part: &[Value]) -> Option<&str> {
    let [run] = part else { return None };
    if run.get("navigationEndpoint").is_some() {
        return None;
    }
    let text = run["text"].as_str()?.trim();
    (text.chars().any(char::is_numeric)
        && !text.starts_with('@')
        && !looks_like_duration(text)
        && parse_year(text).is_none())
    .then_some(text)
}

/// How often a song was played or a video watched, in the service's own words
/// ("3.7B plays"). Found by its place, not its words, which come in the content
/// language: the last figure after the byline's first part.
pub(super) fn count_text(lines: &[&[Value]]) -> Option<String> {
    lines
        .iter()
        .flat_map(|runs| byline_parts(runs))
        .skip(1)
        .filter_map(figure)
        .last()
        .map(ToOwned::to_owned)
}

/// A byline's last figure, after a type label or alone, such as an artist's audience
/// ("Artist • 1.92M monthly audience").
pub(super) fn last_figure(runs: &[Value]) -> Option<String> {
    byline_parts(runs)
        .filter_map(figure)
        .last()
        .map(ToOwned::to_owned)
}

/// The length among a byline's parts ("Song • Eminem • 4:51").
pub(super) fn byline_duration(runs: &[Value]) -> Option<u64> {
    runs.iter()
        .filter_map(|run| run["text"].as_str())
        .find(|text| looks_like_duration(text))
        .and_then(parse_duration)
}

/// A year as the content language writes it: "2025", "2025年", "2025년".
fn parse_year(text: &str) -> Option<i32> {
    let text = text.trim();
    let digits = text.get(..4)?;
    let suffix = &text[4..];
    if suffix.chars().count() > 1 || suffix.is_ascii() && !suffix.is_empty() {
        return None;
    }
    digits
        .parse::<i32>()
        .ok()
        .filter(|year| (1900..2100).contains(year))
}

/// Extract (artists, album, duration) from a song's flex-column byline.
///
/// Runs that link to an `ARTIST` page become artists; a run linking to an
/// `ALBUM` page becomes the album; a bare `m:ss` run becomes the duration.
/// When no linked artist runs exist, the first non-separator text run is used
/// as a plain artist name.
#[must_use]
pub fn parse_song_meta(r: &Value) -> (Vec<Artist>, Option<Album>, Option<u64>) {
    let mut artists: Vec<Artist> = Vec::new();
    let mut album: Option<Album> = None;
    let mut duration: Option<u64> = None;
    let mut fallback_name: Option<String> = None;

    for col in 1..4 {
        let Some(runs) = r["flexColumns"][col]["musicResponsiveListItemFlexColumnRenderer"]["text"]
            ["runs"]
            .as_array()
        else {
            continue;
        };
        for run in runs {
            let Some(text) = run["text"].as_str() else {
                continue;
            };
            if is_separator(text) {
                continue;
            }
            let nav = &run["navigationEndpoint"];
            match page_type(nav) {
                Some(pt) if pt.contains("ARTIST") || pt.contains("USER_CHANNEL") => {
                    artists.push(Artist {
                        name: text.to_string(),
                        id: browse_id(nav),
                    });
                    continue;
                }
                Some(pt) if pt.contains("ALBUM") || pt.contains("AUDIOBOOK") => {
                    album = Some(Album {
                        name: text.to_string(),
                        id: browse_id(nav).unwrap_or_default(),
                    });
                    continue;
                }
                _ => {}
            }
            if duration.is_none() && looks_like_duration(text) {
                duration = parse_duration(text);
                continue;
            }
            if fallback_name.is_none() && !looks_like_duration(text) {
                fallback_name = Some(text.to_string());
            }
        }
    }

    // Fixed-column duration (album/playlist track tables).
    if duration.is_none() {
        if let Some(t) =
            first_run(&r["fixedColumns"][0]["musicResponsiveListItemFixedColumnRenderer"]["text"])
        {
            if looks_like_duration(&t) {
                duration = parse_duration(&t);
            }
        }
    }

    if artists.is_empty() {
        if let Some(name) = fallback_name {
            artists.push(Artist { name, id: None });
        }
    }

    (artists, album, duration)
}

/// Parse artists + year from a two-row/responsive subtitle (albums/playlists).
#[must_use]
pub fn parse_artists_and_year(v: &Value) -> (Vec<Artist>, Option<i32>) {
    let mut artists = Vec::new();
    let mut year = None;
    if let Some(runs) = v["runs"].as_array() {
        for run in runs {
            let Some(text) = run["text"].as_str() else {
                continue;
            };
            if is_separator(text) {
                continue;
            }
            let nav = &run["navigationEndpoint"];
            if let Some(pt) = page_type(nav) {
                if pt.contains("ARTIST") || pt.contains("USER_CHANNEL") {
                    artists.push(Artist {
                        name: text.to_string(),
                        id: browse_id(nav),
                    });
                    continue;
                }
            }
            year = parse_year(text).or(year);
        }
    }
    (artists, year)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn runs(texts: &[&str]) -> Vec<Value> {
        texts.iter().map(|text| json!({ "text": text })).collect()
    }

    #[test]
    fn counts_are_found_by_place_in_every_language() {
        for count in [
            "2.6B plays",
            "2,6 Mrd. Wiedergaben",
            "2.6 مليار عملية تشغيل",
            "再生回数 26億 回",
        ] {
            let artist = runs(&["Eminem"]);
            let plays = runs(&[count]);
            assert_eq!(count_text(&[&artist, &plays]).as_deref(), Some(count));
        }
    }

    #[test]
    fn a_count_is_never_an_artist_a_length_a_year_or_a_link() {
        let byline = runs(&["Song", " • ", "Adele", " • ", "2015", " • ", "4:51"]);
        assert_eq!(count_text(&[&byline]), None);
        assert_eq!(count_text(&[&runs(&["12 Stones"])]), None);
        let mut linked = runs(&["Adele", " • ", "Album 25"]);
        linked[2]["navigationEndpoint"] = json!({});
        assert_eq!(count_text(&[&linked]), None);
    }

    #[test]
    fn an_audience_stands_alone_or_after_a_type() {
        assert_eq!(
            last_figure(&runs(&["Artist", " • ", "256M monthly audience"])).as_deref(),
            Some("256M monthly audience")
        );
        assert_eq!(
            last_figure(&runs(&["2.39M subscribers"])).as_deref(),
            Some("2.39M subscribers")
        );
        assert_eq!(last_figure(&runs(&["Artist"])), None);
        assert_eq!(last_figure(&runs(&["Profile", " • ", "@fan99"])), None);
    }

    #[test]
    fn a_byline_gives_its_length() {
        let byline = runs(&["Song", " • ", "Eminem", " • ", "4:51"]);
        assert_eq!(byline_duration(&byline), Some(291));
        assert_eq!(byline_duration(&runs(&["Song", " • ", "Eminem"])), None);
    }

    #[test]
    fn years_read_with_their_suffix() {
        for text in ["2025", "2025年", "2025년", " 2025 "] {
            let subtitle = json!({ "runs": runs(&["シングル", " • ", text]) });
            assert_eq!(parse_artists_and_year(&subtitle).1, Some(2025), "{text}");
        }
        for text in ["20256", "2025 plays", "2025回再生", "3000", "年"] {
            assert_eq!(parse_year(text), None, "{text}");
        }
    }
}

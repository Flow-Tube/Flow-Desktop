//! Movies & TV history from other apps' export files: Letterboxd, `IMDb`, Trakt, Simkl and
//! `MyAnimeList` (also `AniList`'s `MyAnimeList`-format export). Files are read on this computer only;
//! [`matcher`] then finds each title on TMDB, and [`apply`] writes it as one undoable import.

pub mod apply;
pub mod csv;
pub mod imdb;
pub mod letterboxd;
pub mod mal;
pub mod matcher;
pub mod trakt;

use std::io::Read;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::tracker::TrackStatus;
use crate::errors::{AppError, AppResult};

/// A file larger than this is not an export of a viewing history.
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
/// Inside a ZIP: at most this many files, and this many bytes in all once unpacked.
const MAX_ENTRIES: usize = 2_000;
const MAX_UNPACKED_BYTES: u64 = 256 * 1024 * 1024;
/// Titles in one import.
pub const MAX_ROWS: usize = 20_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImportSource {
    Letterboxd,
    Imdb,
    Trakt,
    Simkl,
    Mal,
}

impl ImportSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Letterboxd => "letterboxd",
            Self::Imdb => "imdb",
            Self::Trakt => "trakt",
            Self::Simkl => "simkl",
            Self::Mal => "mal",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        [
            Self::Letterboxd,
            Self::Imdb,
            Self::Trakt,
            Self::Simkl,
            Self::Mal,
        ]
        .into_iter()
        .find(|s| s.as_str() == text)
    }
}

/// Ids another catalog gave a title.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Ids {
    pub tmdb: Option<u64>,
    pub imdb: Option<String>,
    pub tvdb: Option<u64>,
    pub mal: Option<u64>,
    pub anilist: Option<u64>,
}

/// What a row is, when the file says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RowKind {
    Movie,
    Show,
    /// One episode, found through its own ids (`IMDb` `tt…` of an episode).
    Episode,
    /// A `MyAnimeList` entry: one cour or one film, mapped through `AniList`.
    Anime {
        movie: bool,
    },
}

/// One dated (or undated) watch of a movie, for the diary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Watch {
    /// Milliseconds; `None` when the file has no date.
    pub at: Option<i64>,
    pub rewatch: bool,
    pub rating: Option<u8>,
    pub note: Option<String>,
}

/// One episode of a show the file marks watched.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EpisodeWatch {
    pub season: u32,
    pub episode: u32,
    pub at: Option<i64>,
    pub rating: Option<u8>,
}

/// One title as the file describes it, before it is found on TMDB.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ImportRow {
    pub kind: Option<RowKind>,
    pub ids: Ids,
    pub title: String,
    pub year: Option<u16>,
    pub status: Option<TrackStatus>,
    /// 1 to 10.
    pub rating: Option<u8>,
    pub notes: Option<String>,
    pub rewatches: Option<u32>,
    pub started_at: Option<i64>,
    pub finished_at: Option<i64>,
    /// Movie watches for the diary.
    pub watches: Vec<Watch>,
    /// Seen, with no date ("watched" lists, ratings).
    pub watched: bool,
    /// On the watchlist.
    pub watchlist: bool,
    /// Episodes of a show.
    pub episodes: Vec<EpisodeWatch>,
    /// For an anime entry: how many of its episodes were watched.
    pub anime_watched: Option<u32>,
    /// The viewer's own lists the title is on, by name.
    pub lists: Vec<String>,
}

impl ImportRow {
    pub fn kind_of(kind: RowKind, title: &str, year: Option<u16>) -> Self {
        Self {
            kind: Some(kind),
            title: title.trim().to_string(),
            year,
            ..Self::default()
        }
    }
}

/// A file read: where it came from and its titles.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parsed {
    pub source: ImportSource,
    pub rows: Vec<ImportRow>,
    /// Parts of the file left out, said in the preview ("Trakt lists weren't read").
    pub notes: Vec<String>,
}

/// The files of an export, by name, as text. A single file is one entry.
pub struct Entries(pub Vec<(String, String)>);

impl Entries {
    pub fn named(&self, name: &str) -> Option<&str> {
        self.0
            .iter()
            .find(|(n, _)| base_name(n).eq_ignore_ascii_case(name))
            .map(|(_, text)| text.as_str())
    }
}

/// The file name without its folders.
pub fn base_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

fn too_large() -> AppError {
    AppError::Validation("That file is too large to be an export".into())
}

fn unreadable() -> AppError {
    AppError::Validation("Flow couldn't read that file".into())
}

/// Text from bytes: UTF-8 (with or without a BOM), else Windows-1252, which older CSVs use.
fn text_of(bytes: Vec<u8>) -> String {
    match String::from_utf8(bytes) {
        Ok(text) => text.trim_start_matches('\u{feff}').to_string(),
        Err(err) => encoding_rs::WINDOWS_1252
            .decode(err.as_bytes())
            .0
            .into_owned(),
    }
}

/// Every text entry of a ZIP (CSV, JSON, XML), with caps on count and size.
fn unzip(path: &Path) -> AppResult<Entries> {
    let file = std::fs::File::open(path).map_err(|_| unreadable())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|_| unreadable())?;
    if archive.len() > MAX_ENTRIES {
        return Err(too_large());
    }
    let mut total = 0_u64;
    let mut out = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|_| unreadable())?;
        let name = entry.name().map_err(|_| unreadable())?.into_owned();
        let lower = name.to_ascii_lowercase();
        if entry.is_dir()
            || ![".csv", ".json", ".xml"]
                .iter()
                .any(|ext| lower.ends_with(ext))
        {
            continue;
        }
        total += entry.size();
        if total > MAX_UNPACKED_BYTES {
            return Err(too_large());
        }
        let mut bytes = Vec::new();
        (&mut entry)
            .take(MAX_UNPACKED_BYTES)
            .read_to_end(&mut bytes)
            .map_err(|_| unreadable())?;
        out.push((name, text_of(bytes)));
    }
    Ok(Entries(out))
}

fn gunzip(bytes: &[u8]) -> AppResult<Vec<u8>> {
    let mut out = Vec::new();
    flate2::read::GzDecoder::new(bytes)
        .take(MAX_UNPACKED_BYTES + 1)
        .read_to_end(&mut out)
        .map_err(|_| unreadable())?;
    if out.len() as u64 > MAX_UNPACKED_BYTES {
        return Err(too_large());
    }
    Ok(out)
}

/// Reads an export, working out which app made it from its contents.
pub fn read_file(path: &Path) -> AppResult<Parsed> {
    let size = std::fs::metadata(path).map_err(|_| unreadable())?.len();
    if size > MAX_FILE_BYTES {
        return Err(too_large());
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let bytes = std::fs::read(path).map_err(|_| unreadable())?;
    let entries = if bytes.starts_with(b"PK") {
        unzip(path)?
    } else if bytes.starts_with(&[0x1f, 0x8b]) {
        let inner = name.trim_end_matches(".gz").to_string();
        Entries(vec![(inner, text_of(gunzip(&bytes)?))])
    } else {
        Entries(vec![(name, text_of(bytes))])
    };
    let parsed = read_entries(&entries)?;
    if parsed.rows.len() > MAX_ROWS {
        return Err(too_large());
    }
    Ok(parsed)
}

/// Which app's export `entries` are, then its rows.
pub fn read_entries(entries: &Entries) -> AppResult<Parsed> {
    let first_text = |pred: &dyn Fn(&str) -> bool| entries.0.iter().any(|(_, t)| pred(t));
    if first_text(&|t| t.contains("<myanimelist>")) {
        return mal::read(entries);
    }
    if letterboxd::recognises(entries) {
        return letterboxd::read(entries);
    }
    if imdb::recognises(entries) {
        return imdb::read(entries);
    }
    if let Some(parsed) = trakt::read(entries)? {
        return Ok(parsed);
    }
    Err(AppError::Validation(
        "This isn't an export Flow can read. Use a Letterboxd, IMDb, Trakt, Simkl (JSON) or MyAnimeList export".into(),
    ))
}

/// "2023-05-14" (also with a time after it) as milliseconds at noon UTC, so the day is the same
/// in every time zone. `0000-00-00` and other non-dates are `None`.
pub fn date_ms(text: &str) -> Option<i64> {
    let text = text.trim();
    if let Ok(at) = chrono::DateTime::parse_from_rfc3339(text) {
        return Some(at.timestamp_millis());
    }
    let day = text.get(..10)?;
    let date = chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()?;
    Some(date.and_hms_opt(12, 0, 0)?.and_utc().timestamp_millis())
}

/// A year that could be a film's.
pub fn year_of(text: &str) -> Option<u16> {
    let year: u16 = text.trim().get(..4)?.parse().ok()?;
    (1870..=2100).contains(&year).then_some(year)
}

/// A rating on a 1 to 10 scale; 0 and anything outside it are no rating.
pub fn rating10(value: f64) -> Option<u8> {
    let rounded = value.round();
    (1_u8..=10).find(|n| (f64::from(*n) - rounded).abs() < 0.5)
}

/// Joins rows that are the same title (a Letterboxd film in watched, diary and ratings).
pub fn merge_into(rows: &mut Vec<ImportRow>, key: impl Fn(&ImportRow) -> String, row: ImportRow) {
    let wanted = key(&row);
    if let Some(found) = rows.iter_mut().find(|r| key(r) == wanted) {
        found.status = found.status.or(row.status);
        found.rating = found.rating.or(row.rating);
        if found.notes.is_none() {
            found.notes = row.notes;
        }
        found.watched |= row.watched;
        found.watchlist |= row.watchlist;
        found.watches.extend(row.watches);
        found.episodes.extend(row.episodes);
        for list in row.lists {
            if !found.lists.contains(&list) {
                found.lists.push(list);
            }
        }
        if found.ids.tmdb.is_none() {
            found.ids.tmdb = row.ids.tmdb;
        }
        if found.ids.imdb.is_none() {
            found.ids.imdb = row.ids.imdb;
        }
        if found.ids.tvdb.is_none() {
            found.ids.tvdb = row.ids.tvdb;
        }
    } else {
        rows.push(row);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_land_on_the_same_day_everywhere() {
        let at = date_ms("2023-05-14").unwrap();
        let day = chrono::DateTime::from_timestamp_millis(at).unwrap();
        assert_eq!(day.format("%Y-%m-%d %H").to_string(), "2023-05-14 12");
        assert!(date_ms("0000-00-00").is_none());
        assert!(date_ms("").is_none());
        assert_eq!(
            date_ms("2024-01-02T20:15:00.000Z"),
            Some(
                chrono::DateTime::parse_from_rfc3339("2024-01-02T20:15:00Z")
                    .unwrap()
                    .timestamp_millis()
            )
        );
    }

    #[test]
    fn ratings_and_years_are_checked() {
        assert_eq!(rating10(0.0), None);
        assert_eq!(rating10(7.0), Some(7));
        assert_eq!(rating10(9.0), Some(9));
        assert_eq!(rating10(11.0), None);
        assert_eq!(year_of("1999"), Some(1999));
        assert_eq!(year_of("abc"), None);
    }

    #[test]
    fn nothing_known_is_refused_plainly() {
        let entries = Entries(vec![("x.csv".into(), "a,b\n1,2\n".into())]);
        assert!(matches!(
            read_entries(&entries),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn windows_1252_text_is_read() {
        assert_eq!(text_of(b"Am\xe9lie".to_vec()), "Amélie");
        assert_eq!(text_of("\u{feff}Name".as_bytes().to_vec()), "Name");
    }
}

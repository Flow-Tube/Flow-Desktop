//! The profile's Movies & TV data as files for other apps (Q5): Flow's own JSON (the backup's
//! tracker part, without local file matches, which only mean something on this computer), a CSV
//! that Letterboxd's importer reads, and a plain CSV of every tracked title.

use std::collections::HashMap;
use std::fmt::Write as _;

use serde::Deserialize;
use sqlx::SqlitePool;

use super::backup::{TrackerBackup, export as tracker_export};
use super::model::TitleKind;
use crate::db::title_diary::DiaryEntry;
use crate::db::titles::LibraryEntry;
use crate::errors::AppResult;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Flow,
    Letterboxd,
    Csv,
}

impl ExportFormat {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Flow => "json",
            Self::Letterboxd | Self::Csv => "csv",
        }
    }
}

/// A CSV field, quoted when it needs to be. A leading `=`, `+`, `-` or `@` gets a quote mark in
/// front so a spreadsheet doesn't run it as a formula.
fn field(text: &str) -> String {
    let text = if text.starts_with(['=', '+', '-', '@']) {
        format!("'{text}")
    } else {
        text.to_string()
    };
    if text.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text
    }
}

fn day(ms: Option<i64>) -> String {
    ms.and_then(chrono::DateTime::from_timestamp_millis)
        .map(|at| at.format("%Y-%m-%d").to_string())
        .unwrap_or_default()
}

fn line(out: &mut String, fields: &[String]) {
    let joined: Vec<String> = fields.iter().map(|f| field(f)).collect();
    let _ = writeln!(out, "{}", joined.join(","));
}

/// Letterboxd's import columns: every dated movie watch, then movies finished or rated with no
/// diary line, undated. Shows are left out; Letterboxd has none.
pub fn letterboxd(library: &[LibraryEntry], diary: &[DiaryEntry]) -> String {
    let movies: HashMap<u64, &LibraryEntry> = library
        .iter()
        .filter(|e| e.kind == TitleKind::Movie)
        .map(|e| (e.tmdb, e))
        .collect();
    let mut out = String::new();
    line(
        &mut out,
        &[
            "tmdbID",
            "Title",
            "Year",
            "Rating10",
            "WatchedDate",
            "Rewatch",
            "Review",
        ]
        .map(String::from),
    );
    let mut logged = std::collections::HashSet::new();
    let mut watches: Vec<&DiaryEntry> = diary
        .iter()
        .filter(|d| d.kind == TitleKind::Movie)
        .collect();
    watches.sort_by_key(|d| (d.watched_at, d.id));
    for watch in watches {
        logged.insert(watch.tmdb);
        let year = movies.get(&watch.tmdb).and_then(|e| e.year);
        line(
            &mut out,
            &[
                watch.tmdb.to_string(),
                watch.title.clone(),
                year.map(|y| y.to_string()).unwrap_or_default(),
                watch.rating.map(|r| r.to_string()).unwrap_or_default(),
                day(watch.watched_at),
                if watch.rewatch { "Yes" } else { "" }.to_string(),
                watch.note.clone().unwrap_or_default(),
            ],
        );
    }
    let mut rest: Vec<&&LibraryEntry> = movies
        .values()
        .filter(|e| !logged.contains(&e.tmdb))
        .filter(|e| e.status == super::tracker::TrackStatus::Completed || e.rating.is_some())
        .collect();
    rest.sort_by_key(|e| e.tmdb);
    for entry in rest {
        line(
            &mut out,
            &[
                entry.tmdb.to_string(),
                entry.title.clone(),
                entry.year.map(|y| y.to_string()).unwrap_or_default(),
                entry.rating.map(|r| r.to_string()).unwrap_or_default(),
                day(entry.finished_at),
                String::new(),
                String::new(),
            ],
        );
    }
    out
}

/// Every tracked title with its status, rating, notes and dates, plus how many of a show's
/// episodes were watched.
pub fn plain(backup: &TrackerBackup) -> String {
    let mut episodes: HashMap<u64, u32> = HashMap::new();
    for record in backup.progress.iter().filter(|p| p.watched) {
        if let Some(super::id::TitleId::Episode { show, .. }) =
            super::id::TitleId::parse(&record.media_id)
        {
            *episodes.entry(show).or_default() += 1;
        }
    }
    let mut out = String::new();
    line(
        &mut out,
        &[
            "Kind",
            "TMDB",
            "Title",
            "Year",
            "Status",
            "Rating10",
            "Episodes watched",
            "Started",
            "Finished",
            "Rewatches",
            "Notes",
        ]
        .map(String::from),
    );
    for entry in &backup.library {
        let watched = match entry.kind {
            TitleKind::Tv => episodes.get(&entry.tmdb).copied().unwrap_or(0).to_string(),
            TitleKind::Movie => String::new(),
        };
        line(
            &mut out,
            &[
                entry.kind.as_str().to_string(),
                entry.tmdb.to_string(),
                entry.title.clone(),
                entry.year.map(|y| y.to_string()).unwrap_or_default(),
                entry.status.as_str().to_string(),
                entry.rating.map(|r| r.to_string()).unwrap_or_default(),
                watched,
                day(entry.started_at),
                day(entry.finished_at),
                entry.rewatches.to_string(),
                entry.notes.clone().unwrap_or_default(),
            ],
        );
    }
    out
}

/// The file's text in `format`.
pub async fn export(pool: &SqlitePool, format: ExportFormat) -> AppResult<String> {
    let mut backup = tracker_export(pool).await?;
    backup.matches.clear();
    Ok(match format {
        ExportFormat::Flow => serde_json::to_string_pretty(&backup)?,
        ExportFormat::Letterboxd => letterboxd(&backup.library, &backup.diary),
        ExportFormat::Csv => plain(&backup),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::title_diary::DiarySource;
    use crate::titles::tracker::TrackStatus;

    fn entry(kind: TitleKind, tmdb: u64, title: &str) -> LibraryEntry {
        LibraryEntry::untracked(kind, tmdb, title.into(), Some(1995), None)
    }

    fn watch(tmdb: u64, title: &str, at: i64, note: Option<&str>) -> DiaryEntry {
        DiaryEntry {
            id: at,
            media_id: format!("title:m{tmdb}"),
            title_id: format!("title:m{tmdb}"),
            kind: TitleKind::Movie,
            tmdb,
            title: title.into(),
            poster: None,
            season: None,
            episode: None,
            episodes: None,
            watched_at: Some(at),
            rewatch: false,
            rating: Some(9),
            note: note.map(str::to_string),
            source: DiarySource::Play,
            created_at: at,
        }
    }

    #[test]
    fn letterboxd_csv_has_every_watch_and_unlogged_finished_movies() {
        let mut heat = entry(TitleKind::Movie, 949, "Heat");
        heat.status = TrackStatus::Completed;
        let mut fargo = entry(TitleKind::Movie, 275, "Fargo, the film");
        fargo.status = TrackStatus::Completed;
        fargo.rating = Some(8);
        let plan = entry(TitleKind::Movie, 1, "Later");
        let show = entry(TitleKind::Tv, 1396, "Breaking Bad");
        let text = letterboxd(
            &[heat, fargo, plan, show],
            &[watch(
                949,
                "Heat",
                1_700_000_000_000,
                Some("Again, \"great\""),
            )],
        );
        let rows: Vec<&str> = text.lines().collect();
        assert_eq!(
            rows[0],
            "tmdbID,Title,Year,Rating10,WatchedDate,Rewatch,Review"
        );
        assert_eq!(
            rows[1],
            "949,Heat,1995,9,2023-11-14,,\"Again, \"\"great\"\"\""
        );
        assert_eq!(rows[2], "275,\"Fargo, the film\",1995,8,,,");
        assert_eq!(rows.len(), 3, "plan-to-watch movies and shows are left out");
    }

    #[test]
    fn formulas_are_not_run_by_spreadsheets() {
        assert_eq!(field("=HYPERLINK(1)"), "'=HYPERLINK(1)");
        assert_eq!(field("plain"), "plain");
    }
}

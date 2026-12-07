//! Matching local video files to movies and episodes (Phase 5, Q10). Runs on files that are new or
//! changed since their last match; a confident match is made by itself, the rest wait for review.
//! Only the cleaned name and year go to TMDB, never the path. Files are never renamed or moved.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use futures_util::StreamExt as _;
use sqlx::SqlitePool;

use super::catalog::{Reference, best_result, normalized};
use super::filename::{ParsedName, Part, parse};
use super::id::TitleId;
use super::model::{TitleKind, TitleSummary};
use super::tmdb::Tmdb;
use crate::db::title_local_matches::{self as store, Confidence, LocalMatch};
use crate::errors::AppResult;
use crate::local_media::LocalMediaFile;

const AT_ONCE: usize = 4;
/// Files matched per run: a first scan of a large library is spread over several runs instead of
/// sending thousands of searches at once.
const PER_RUN: usize = 200;

/// A file nothing was found for is looked up again after this long: TMDB adds titles, and a
/// better name reader may read it now.
const RETRY_NONE_MS: i64 = 7 * 24 * 60 * 60 * 1000;

static RUNNING: AtomicBool = AtomicBool::new(false);

/// What a file was matched to.
pub(crate) struct Found {
    pub media: TitleId,
    pub summary: TitleSummary,
    pub sure: bool,
}

/// The chosen library folder a file is in: the deepest one holding it, else its own folder.
/// Whether a library file can be opened now. A NAS or an unplugged drive can make a lookup hang,
/// so it is given two seconds.
pub async fn reachable(path: &Path) -> bool {
    tokio::time::timeout(std::time::Duration::from_secs(2), tokio::fs::metadata(path))
        .await
        .is_ok_and(|meta| meta.is_ok_and(|m| m.is_file()))
}

pub fn library_root<'a>(file: &'a LocalMediaFile, roots: &'a [String]) -> &'a Path {
    let path = Path::new(&file.path);
    roots
        .iter()
        .map(Path::new)
        .filter(|root| path.starts_with(root))
        .max_by_key(|root| root.as_os_str().len())
        .unwrap_or_else(|| Path::new(&file.folder_path))
}

/// The folders between the library folder and the file, nearest first, the library folder's own
/// name last.
fn folders_of(file: &LocalMediaFile, roots: &[String]) -> Vec<String> {
    let path = Path::new(&file.path);
    let root = library_root(file, roots);
    let mut folders: Vec<String> = path
        .parent()
        .and_then(|parent| parent.strip_prefix(root).ok())
        .map(|inside| {
            inside
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    folders.reverse();
    folders.extend(root.file_name().map(|n| n.to_string_lossy().into_owned()));
    folders
}

/// What the file's name and folders say it is.
pub fn read_name(file: &LocalMediaFile, roots: &[String]) -> Option<ParsedName> {
    let stem = Path::new(&file.file_name)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())?;
    let folders = folders_of(file, roots);
    let folders: Vec<&str> = folders.iter().map(String::as_str).collect();
    parse(&stem, &folders)
}

fn named(result: &TitleSummary, name: &str) -> bool {
    let name = normalized(name);
    normalized(&result.title) == name || normalized(&result.original_title) == name
}

/// The exact-named result, sure when the year agrees or nothing else carries the name; else a
/// guess for review.
fn pick(results: &[TitleSummary], name: &str, year: Option<u16>) -> Option<(TitleSummary, bool)> {
    let exact: Vec<&TitleSummary> = results.iter().filter(|r| named(r, name)).collect();
    if let Some(first) = exact.first() {
        let sure = match year {
            Some(year) => exact.iter().any(|r| r.year == Some(year)),
            None => exact.len() == 1,
        };
        let chosen = year
            .and_then(|year| exact.iter().find(|r| r.year == Some(year)))
            .unwrap_or(first);
        return Some(((*chosen).clone(), sure));
    }
    let reference = Reference {
        title: name.to_string(),
        year,
        ..Reference::default()
    };
    // A release's short name ("Frieren" for "Frieren: Beyond Journey's End") is only ever a guess.
    let short = normalized(name);
    best_result(&reference, results)
        .or_else(|| {
            results
                .iter()
                .find(|r| !short.is_empty() && normalized(&r.title).starts_with(&short))
                .cloned()
        })
        .map(|r| (r, false))
}

async fn search(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    parsed: &ParsedName,
    kind: TitleKind,
) -> AppResult<Option<(TitleSummary, bool)>> {
    let names = std::iter::once(&parsed.title).chain(&parsed.folder_title);
    for name in names {
        let mut results = tmdb.search_kind(pool, name, kind, parsed.year).await?;
        if results.is_empty() && parsed.year.is_some() {
            // A year one off (a festival date, a late release) still finds the title, for review.
            results = tmdb.search_kind(pool, name, kind, None).await?;
        }
        if let Some((summary, sure)) = pick(&results, name, parsed.year) {
            return Ok(Some((summary, sure)));
        }
    }
    Ok(None)
}

/// The season and episode an absolute number falls on, counting regular seasons in order.
fn absolute_episode(seasons: &[(u32, u32)], number: u32) -> Option<(u32, u32)> {
    let mut before = 0;
    for &(season, count) in seasons.iter().filter(|(season, _)| *season > 0) {
        if number <= before + count {
            return Some((season, number - before));
        }
        before += count;
    }
    None
}

pub(crate) async fn find(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    parsed: &ParsedName,
) -> AppResult<Option<Found>> {
    if parsed.part == Part::Whole {
        return Ok(search(tmdb, pool, parsed, TitleKind::Movie)
            .await?
            .map(|(summary, sure)| Found {
                media: TitleId::Movie(summary.tmdb),
                summary,
                sure,
            }));
    }
    let Some((summary, named_sure)) = search(tmdb, pool, parsed, TitleKind::Tv).await? else {
        return Ok(None);
    };
    let show = tmdb.show(pool, summary.tmdb).await?;
    let seasons: Vec<(u32, u32)> = show
        .seasons
        .iter()
        .map(|s| (s.number, s.episode_count))
        .collect();
    let (season, episode, known) = match parsed.part {
        Part::Episode { season, episode } => {
            let known = seasons
                .iter()
                .any(|&(s, count)| s == season && episode <= count);
            (season, episode, known)
        }
        Part::Absolute(number) => match absolute_episode(&seasons, number) {
            Some((season, episode)) => (season, episode, true),
            None => (1, number, false),
        },
        Part::Whole => unreachable!("movies return above"),
    };
    Ok(Some(Found {
        media: TitleId::Episode {
            show: summary.tmdb,
            season,
            episode,
        },
        summary,
        sure: named_sure && known && episode > 0,
    }))
}

async fn match_file(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    file: &LocalMediaFile,
    roots: &[String],
    now: i64,
) -> AppResult<LocalMatch> {
    let empty = || LocalMatch {
        file_id: file.id.clone(),
        media_id: None,
        title: String::new(),
        year: None,
        poster: None,
        confidence: Confidence::None,
        confirmed: false,
        modified_ms: file.modified_ms,
        matched_at: now,
    };
    // A sample, a trailer or an extra: nothing to look up, and the review list leaves it out.
    let Some(parsed) = read_name(file, roots) else {
        return Ok(empty());
    };
    let Some(found) = find(tmdb, pool, &parsed).await? else {
        return Ok(empty());
    };
    Ok(LocalMatch {
        file_id: file.id.clone(),
        media_id: Some(found.media.to_string()),
        title: found.summary.title,
        year: found.summary.year,
        poster: found.summary.poster,
        confidence: if found.sure {
            Confidence::Sure
        } else {
            Confidence::Likely
        },
        confirmed: false,
        modified_ms: file.modified_ms,
        matched_at: now,
    })
}

/// Videos not matched yet, changed since, or with nothing found a while ago; oldest first.
fn waiting<'a>(
    files: &'a [LocalMediaFile],
    known: &HashMap<String, LocalMatch>,
    now: i64,
) -> Vec<&'a LocalMediaFile> {
    let mut waiting: Vec<&LocalMediaFile> = files
        .iter()
        .filter(|f| f.kind == "video")
        .filter(|f| {
            known.get(&f.id).is_none_or(|m| {
                !m.confirmed
                    && (m.modified_ms != f.modified_ms
                        || m.confidence == Confidence::None && now - m.matched_at > RETRY_NONE_MS)
            })
        })
        .collect();
    waiting.sort_by_key(|f| f.added_ms);
    waiting.truncate(PER_RUN);
    waiting
}

/// Matches the files waiting; returns how many were written. A run already going makes this one
/// return 0. A file whose search failed (offline) is left for the next run.
pub async fn run(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    files: &[LocalMediaFile],
    roots: &[String],
    now: i64,
) -> usize {
    if RUNNING.swap(true, Ordering::AcqRel) {
        return 0;
    }
    let known: HashMap<String, LocalMatch> = match store::all(pool).await {
        Ok(rows) => rows.into_iter().map(|m| (m.file_id.clone(), m)).collect(),
        Err(error) => {
            tracing::warn!(%error, "[titles] reading local file matches failed");
            RUNNING.store(false, Ordering::Release);
            return 0;
        }
    };
    let files: Vec<LocalMediaFile> = waiting(files, &known, now).into_iter().cloned().collect();
    let results: Vec<bool> = futures_util::stream::iter(files)
        .map(|file| async move {
            match match_file(tmdb, pool, &file, roots, now).await {
                Ok(found) => store::put(pool, &found).await.is_ok(),
                Err(error) => {
                    tracing::debug!(%error, file = %file.id, "[titles] matching a local file failed");
                    false
                }
            }
        })
        .buffer_unordered(AT_ONCE)
        .collect()
        .await;
    let written = results.into_iter().filter(|w| *w).count();
    RUNNING.store(false, Ordering::Release);
    written
}

/// A matched file played in the local player: the position also goes to its title, so status,
/// diary (as `file` lines) and Up next follow. Files that aren't confirmed or sure are left alone,
/// and nothing happens while Movies & TV is off.
pub async fn played(
    tmdb: &Tmdb,
    pool: &SqlitePool,
    file_id: &str,
    position_ms: i64,
    duration_ms: i64,
    now: i64,
) -> AppResult<()> {
    let titles_on = matches!(
        crate::db::settings::get_setting(pool, "titles_enabled").await,
        Ok(Some(ref value)) if value == "true"
    );
    if !titles_on || duration_ms <= 0 {
        return Ok(());
    }
    let Some(media) = store::for_file(pool, file_id)
        .await?
        .filter(LocalMatch::counts)
        .and_then(|m| m.media_id)
        .and_then(|id| TitleId::parse(&id))
    else {
        return Ok(());
    };
    let position_ms = position_ms.clamp(0, duration_ms);
    let saved =
        crate::db::titles::save_progress(pool, media, position_ms, duration_ms, now).await?;
    super::tracking::after_playing(
        tmdb,
        pool,
        media,
        position_ms,
        saved,
        now,
        crate::db::title_diary::DiarySource::File,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary(title: &str, year: u16) -> TitleSummary {
        TitleSummary {
            id: "title:m1".into(),
            kind: TitleKind::Movie,
            tmdb: u64::from(year),
            title: title.into(),
            original_title: title.into(),
            year: Some(year),
            overview: String::new(),
            poster: None,
            backdrop: None,
            rating: None,
        }
    }

    #[tokio::test]
    async fn a_sure_file_moves_its_title_on_and_a_guess_does_not() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let tmdb = Tmdb::from_settings();
        let matrix = crate::db::titles::LibraryEntry::untracked(
            TitleKind::Movie,
            603,
            "The Matrix".into(),
            Some(1999),
            None,
        );
        crate::db::titles::set_saved(&pool, &matrix, true, 1)
            .await
            .unwrap();
        let mut found = LocalMatch {
            file_id: "local_0123456789abcdef".into(),
            media_id: Some("title:m603".into()),
            title: "The Matrix".into(),
            year: Some(1999),
            poster: None,
            confidence: Confidence::Likely,
            confirmed: false,
            modified_ms: 1,
            matched_at: 1,
        };
        store::put(&pool, &found).await.unwrap();
        let watched = || async {
            sqlx::query_scalar::<_, bool>(
                "SELECT watched FROM title_progress WHERE media_id = 'title:m603'",
            )
            .fetch_optional(&pool)
            .await
            .unwrap()
        };

        // Movies & TV off: nothing moves, even for a sure match.
        found.confidence = Confidence::Sure;
        store::put(&pool, &found).await.unwrap();
        played(&tmdb, &pool, &found.file_id, 7_500_000, 8_000_000, 2)
            .await
            .unwrap();
        assert_eq!(watched().await, None);

        crate::db::settings::set_setting(&pool, "titles_enabled", "true")
            .await
            .unwrap();
        found.confidence = Confidence::Likely;
        store::put(&pool, &found).await.unwrap();
        played(&tmdb, &pool, &found.file_id, 7_500_000, 8_000_000, 3)
            .await
            .unwrap();
        assert_eq!(watched().await, None);

        found.confidence = Confidence::Sure;
        store::put(&pool, &found).await.unwrap();
        played(&tmdb, &pool, &found.file_id, 7_500_000, 8_000_000, 4)
            .await
            .unwrap();
        assert_eq!(watched().await, Some(true));
        let lines = crate::db::title_diary::diary_all(&pool).await.unwrap();
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].source, crate::db::title_diary::DiarySource::File);
    }

    #[test]
    fn an_exact_name_and_year_is_sure_and_a_guess_is_not() {
        let results = [summary("Arrival", 1996), summary("Arrival", 2016)];
        let (chosen, sure) = pick(&results, "arrival", Some(2016)).unwrap();
        assert_eq!((chosen.year, sure), (Some(2016), true));
        // Two films share the name and no year tells them apart.
        let (_, sure) = pick(&results, "Arrival", None).unwrap();
        assert!(!sure);
        let (chosen, sure) = pick(&[summary("The Arrival", 2016)], "Arrival", Some(2016)).unwrap();
        assert_eq!((chosen.title.as_str(), sure), ("The Arrival", false));
        assert!(pick(&[summary("Heat", 1995)], "Arrival", Some(2016)).is_none());
        let long = [summary("Frieren: Beyond Journey's End", 2023)];
        let (chosen, sure) = pick(&long, "Frieren", None).unwrap();
        assert_eq!((chosen.year, sure), (Some(2023), false));
    }

    #[test]
    fn absolute_numbers_count_through_regular_seasons() {
        let seasons = [(0, 5), (1, 28), (2, 12)];
        assert_eq!(absolute_episode(&seasons, 12), Some((1, 12)));
        assert_eq!(absolute_episode(&seasons, 30), Some((2, 2)));
        assert_eq!(absolute_episode(&seasons, 41), None);
    }

    fn video(id: &str, modified_ms: i64) -> LocalMediaFile {
        LocalMediaFile {
            id: id.into(),
            kind: "video".into(),
            modified_ms,
            ..sample_file()
        }
    }

    fn row(
        id: &str,
        confidence: Confidence,
        confirmed: bool,
        matched_at: i64,
    ) -> (String, LocalMatch) {
        let found = LocalMatch {
            file_id: id.into(),
            media_id: None,
            title: String::new(),
            year: None,
            poster: None,
            confidence,
            confirmed,
            modified_ms: 1,
            matched_at,
        };
        (id.into(), found)
    }

    #[test]
    fn new_changed_and_long_missed_files_are_looked_up_again() {
        let now = RETRY_NONE_MS * 2;
        let files = [
            video("new", 1),
            video("confirmed", 9),
            video("guessed", 1),
            video("changed", 9),
            video("missed long ago", 1),
            video("missed today", 1),
        ];
        let known: HashMap<String, LocalMatch> = [
            row("confirmed", Confidence::None, true, 0),
            row("guessed", Confidence::Likely, false, 0),
            row("changed", Confidence::Sure, false, now),
            row("missed long ago", Confidence::None, false, 0),
            row("missed today", Confidence::None, false, now),
        ]
        .into_iter()
        .collect();
        let ids: Vec<&str> = waiting(&files, &known, now)
            .iter()
            .map(|f| f.id.as_str())
            .collect();
        assert_eq!(ids, ["new", "changed", "missed long ago"]);
    }

    #[test]
    fn folders_run_nearest_first_and_end_with_the_library_folder() {
        let file = sample_file();
        let roots = ["/media/Movies".to_string(), "/media/Shows".to_string()];
        assert_eq!(
            folders_of(&file, &roots),
            ["Season 01", "Breaking Bad", "Shows"]
        );
        // Without a chosen folder holding it, only its own folder is read.
        assert_eq!(folders_of(&file, &[]), ["Season 01"]);
        let parsed = read_name(&file, &roots).unwrap();
        assert_eq!(parsed.title, "Breaking Bad");
        assert_eq!(
            parsed.part,
            Part::Episode {
                season: 1,
                episode: 2
            }
        );
    }

    fn sample_file() -> LocalMediaFile {
        LocalMediaFile {
            id: "local_0123456789abcdef".into(),
            path: "/media/Shows/Breaking Bad/Season 01/S01E02.mkv".into(),
            folder_path: "/media/Shows/Breaking Bad/Season 01".into(),
            kind: "video".into(),
            title: String::new(),
            file_name: "S01E02.mkv".into(),
            artist: String::new(),
            album: String::new(),
            duration_ms: 0,
            size_bytes: 0,
            added_ms: 0,
            modified_ms: 0,
            width: 0,
            height: 0,
            frame_rate: None,
            bitrate_kbps: None,
            video_codec: String::new(),
            audio_codec: String::new(),
        }
    }
}

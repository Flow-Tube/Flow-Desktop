//! Videos watched in a browser, from the history it keeps itself: Chromium's `History` and Firefox's
//! `places.sqlite`, which the browsers built on them use too. A visit says which page was open and
//! when, so there is no channel, no length and no telling how far a video was watched; how long the
//! page stayed open is not that.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use sqlx::SqlitePool;

use super::db_file::{
    are_real_tables, copy_live_to_temp, fetch_rows, int_at, open_live_copy, text_at,
};
use super::{Found, ImportError, MAX_WATCHES, Watch, clean, is_video_id};
use crate::db::watch_history;
use crate::sync::changes;

pub const CHROMIUM_FILE: &str = "History";
pub const FIREFOX_FILE: &str = "places.sqlite";

/// Chromium counts microseconds from 1601, Firefox from 1970.
const CHROMIUM_EPOCH_MS: i64 = 11_644_473_600_000;

/// Two visits to one video this close are one: a reload, or a short link that led to the page.
const SAME_VISIT_MS: u64 = 30_000;

const YOUTUBE_HOSTS: [&str; 4] = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "www.youtube-nocookie.com",
];
const MUSIC_HOST: &str = "music.youtube.com";
const SHORT_LINK_HOSTS: [&str; 2] = ["youtu.be", "www.youtu.be"];

/// What one browser history holds about `YouTube`.
#[derive(Debug, Default, PartialEq)]
pub struct BrowserHistory {
    /// One entry per video, its last visit, newest first.
    pub watches: Vec<Watch>,
    pub visits: usize,
    pub oldest_visit: u64,
}

#[derive(Debug, PartialEq, Eq)]
struct VisitedVideo {
    id: String,
    is_short: bool,
    is_music: bool,
}

fn visited_video(url: &str) -> Option<VisitedVideo> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let (host, rest) = rest.split_at(rest.find(['/', '?', '#']).unwrap_or(rest.len()));
    let host = host.to_ascii_lowercase();
    let rest = rest.split('#').next().unwrap_or_default();
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    let mut parts = path.split('/').filter(|part| !part.is_empty());
    let is_music = host == MUSIC_HOST;
    let mut is_short = false;
    let id = if SHORT_LINK_HOSTS.contains(&host.as_str()) {
        parts.next()?
    } else if is_music || YOUTUBE_HOSTS.contains(&host.as_str()) {
        match parts.next()? {
            "watch" => query.split('&').find_map(|part| part.strip_prefix("v="))?,
            "shorts" => {
                is_short = true;
                parts.next()?
            }
            "live" | "embed" | "v" => parts.next()?,
            _ => return None,
        }
    } else {
        return None;
    };
    is_video_id(id).then(|| VisitedVideo {
        id: id.to_string(),
        is_short,
        is_music,
    })
}

/// The video's name in a tab title: no unread count in front, no site name behind. Empty for a tab
/// that had no title of its own yet.
fn title_of_tab(tab: &str) -> String {
    let mut title = tab.trim();
    if let Some((count, rest)) = title
        .strip_prefix('(')
        .and_then(|rest| rest.split_once(") "))
        // Four digits are a year, which titles do start with.
        && (1..=3).contains(&count.len())
        && count.bytes().all(|b| b.is_ascii_digit() || b == b'+')
    {
        title = rest;
    }
    for site in ["YouTube Music", "YouTube"] {
        if title == site {
            return String::new();
        }
        if let Some(name) = title.strip_suffix(site).and_then(|name| {
            name.strip_suffix(" - ")
                .or_else(|| name.strip_suffix(" | "))
        }) {
            title = name;
            break;
        }
    }
    if title.contains("youtube.com/") || title.contains("youtu.be/") {
        return String::new();
    }
    clean(title)
}

/// Adds up visits listed newest first.
#[derive(Default)]
struct Collected {
    history: BrowserHistory,
    /// Where each video's entry is, and its visit counted last.
    seen: HashMap<String, (usize, u64)>,
}

impl Collected {
    fn visit(&mut self, url: &str, tab: &str, at: i64, now: u64) {
        let Some(video) = visited_video(url) else {
            return;
        };
        let Some(at) = u64::try_from(at).ok().filter(|at| *at > 0) else {
            return;
        };
        let at = at.min(now);
        let history = &mut self.history;
        history.oldest_visit = if history.visits == 0 {
            at
        } else {
            history.oldest_visit.min(at)
        };
        let title = title_of_tab(tab);
        if let Some((index, counted)) = self.seen.get_mut(&video.id) {
            let watch = &mut history.watches[*index];
            watch.is_short |= video.is_short;
            watch.is_music |= video.is_music;
            if watch.title.is_empty() {
                watch.title = title;
            }
            if counted.abs_diff(at) >= SAME_VISIT_MS {
                *counted = at;
                history.visits += 1;
            }
            return;
        }
        if history.watches.len() >= MAX_WATCHES {
            return;
        }
        self.seen
            .insert(video.id.clone(), (history.watches.len(), at));
        history.visits += 1;
        history.watches.push(Watch {
            video_id: video.id,
            title,
            watched_at: at,
            is_music: video.is_music,
            is_short: video.is_short,
            ..Watch::default()
        });
    }
}

/// The history file inside a picked profile folder, or the picked file itself. A browser's whole data
/// folder stands for its default profile.
fn history_file(picked: &Path) -> Result<PathBuf, ImportError> {
    if !picked.is_dir() {
        return Ok(picked.to_path_buf());
    }
    [
        picked.join(CHROMIUM_FILE),
        picked.join(FIREFOX_FILE),
        picked.join("Default").join(CHROMIUM_FILE),
    ]
    .into_iter()
    .find(|file| file.is_file())
    .ok_or(ImportError::NoContent)
}

async fn read_visits(pool: &SqlitePool, now: u64) -> Result<BrowserHistory, ImportError> {
    // Frames inside other pages are left out: an embedded player was not a visit.
    let (sql, epoch_ms) = if are_real_tables(pool, &["visits", "urls"]).await? {
        (
            "SELECT u.url, substr(u.title, 1, 2000), v.visit_time / 1000
             FROM visits v INNER JOIN urls u ON u.id = v.url
             WHERE u.url LIKE 'http%://%youtu%' AND (v.transition & 255) NOT IN (3, 4)
             ORDER BY v.visit_time DESC LIMIT ?",
            CHROMIUM_EPOCH_MS,
        )
    } else if are_real_tables(pool, &["moz_historyvisits", "moz_places"]).await? {
        (
            "SELECT p.url, substr(p.title, 1, 2000), h.visit_date / 1000
             FROM moz_historyvisits h INNER JOIN moz_places p ON p.id = h.place_id
             WHERE p.url LIKE 'http%://%youtu%' AND h.visit_type NOT IN (4, 8)
             ORDER BY h.visit_date DESC LIMIT ?",
            0,
        )
    } else {
        return Err(ImportError::InvalidFormat);
    };
    let rows = fetch_rows(pool, sql).await?;
    let mut collected = Collected::default();
    for row in &rows {
        let at = int_at(row, 2).saturating_sub(epoch_ms);
        collected.visit(&text_at(row, 0), &text_at(row, 1), at, now);
    }
    Ok(collected.history)
}

/// Reads the history of a browser that may be running, from its profile folder or the file itself.
pub async fn read_browser_history(picked: &Path, now: u64) -> Result<BrowserHistory, ImportError> {
    let file = history_file(picked)?;
    let temp = tokio::task::spawn_blocking(move || copy_live_to_temp(&file))
        .await
        .map_err(|error| ImportError::Failed(error.to_string()))??;
    let pool = open_live_copy(&temp).await?;
    let history = read_visits(&pool, now).await;
    pool.close().await;
    let history = history?;
    if history.watches.is_empty() {
        return Err(ImportError::NoVideos);
    }
    Ok(history)
}

/// How a browser's history compares with the one Flow has.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Comparison {
    /// Videos the import would add.
    pub new: usize,
    /// Positions of the videos nothing here knows the channel of, newest first.
    pub unknown: Vec<usize>,
}

pub async fn compare(
    pool: &SqlitePool,
    history: &BrowserHistory,
) -> Result<Comparison, ImportError> {
    let failed = |error: String| ImportError::Failed(error);
    let ids: Vec<String> = history.watches.iter().map(|w| w.video_id.clone()).collect();
    // Whether a row here has its channel, by video.
    let here: HashMap<String, bool> = watch_history::get_watch_records(pool, &ids)
        .await
        .map_err(|error| failed(error.to_string()))?
        .into_iter()
        .map(|row| {
            let named = row.channel_name.is_some_and(|name| !name.is_empty());
            (row.video_id, named)
        })
        .collect();
    // Removed here after the visit, so the import leaves them out.
    let removed: HashMap<String, i64> = sqlx::query_as(
        "SELECT item_key, changed_at_ms FROM sync_changes WHERE collection = ? AND deleted = 1",
    )
    .bind(changes::WATCH_HISTORY)
    .fetch_all(pool)
    .await
    .map_err(|error| failed(error.to_string()))?
    .into_iter()
    .collect();
    let mut comparison = Comparison::default();
    for (index, watch) in history.watches.iter().enumerate() {
        let known = here.get(&watch.video_id);
        let stays_out = removed
            .get(&watch.video_id)
            .and_then(|at| u64::try_from(*at).ok())
            .is_some_and(|at| at >= watch.watched_at);
        if known.is_none() && stays_out {
            continue;
        }
        if known.is_none() {
            comparison.new += 1;
        }
        if known != Some(&true) {
            comparison.unknown.push(index);
        }
    }
    Ok(comparison)
}

/// A channel's name as the lookup gives it, without what `YouTube` Music adds to an artist's own.
fn channel_label(name: &str) -> &str {
    name.strip_suffix(" - Topic").unwrap_or(name)
}

/// Puts looked-up details in. A tab can keep the last video's title for a moment after the address
/// changed, so the real one always wins.
pub fn fill_details(watch: &mut Watch, details: &crate::models::video::VideoMetadata) {
    if !details.title.is_empty() {
        watch.title = clean(&details.title);
    }
    watch.channel_name = clean(channel_label(&details.channel_name));
    watch.channel_id = details.channel_id.clone().unwrap_or_default();
    watch.duration_seconds = details.duration_seconds.unwrap_or(0);
}

impl From<BrowserHistory> for Found {
    /// A video nobody could name shows its id, as one from a playlist file does.
    fn from(history: BrowserHistory) -> Self {
        let mut watches = history.watches;
        for watch in &mut watches {
            if watch.title.is_empty() {
                watch.title.clone_from(&watch.video_id);
            }
        }
        Self {
            watches,
            ..Self::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::db_file::test_db;
    use super::super::test_support::TempDir;
    use super::*;

    const NOW: u64 = 1_800_000_000_000;

    fn video(url: &str) -> Option<(String, bool, bool)> {
        visited_video(url).map(|v| (v.id, v.is_short, v.is_music))
    }

    #[test]
    fn every_kind_of_video_page_is_read() {
        let id = || "abcdefghijk".to_string();
        for url in [
            "https://www.youtube.com/watch?v=abcdefghijk",
            "https://m.youtube.com/watch?list=PL1&v=abcdefghijk&t=5s#x",
            "http://youtube.com/live/abcdefghijk?feature=share",
            "https://youtu.be/abcdefghijk?si=1",
            "https://www.youtube-nocookie.com/embed/abcdefghijk",
            "https://WWW.YouTube.com/v/abcdefghijk",
        ] {
            assert_eq!(video(url), Some((id(), false, false)), "{url}");
        }
        assert_eq!(
            video("https://www.youtube.com/shorts/abcdefghijk"),
            Some((id(), true, false))
        );
        assert_eq!(
            video("https://music.youtube.com/watch?v=abcdefghijk&list=RD"),
            Some((id(), false, true))
        );
    }

    #[test]
    fn other_pages_and_other_sites_are_not_videos() {
        for url in [
            "https://www.youtube.com/",
            "https://www.youtube.com/results?search_query=watch",
            "https://www.youtube.com/@name/videos",
            "https://www.youtube.com/playlist?list=PL1",
            "https://www.youtube.com/watch?v=short",
            "https://www.youtube.com/redirect?q=https://youtu.be/abcdefghijk",
            "https://example.com/?u=https://www.youtube.com/watch?v=abcdefghijk",
            "https://youtube.com.example.com/watch?v=abcdefghijk",
            "https://www.youtube.com@example.com/watch?v=abcdefghijk",
            "chrome-extension://x/https://www.youtube.com/watch?v=abcdefghijk",
        ] {
            assert_eq!(video(url), None, "{url}");
        }
    }

    #[test]
    fn a_tab_title_loses_what_the_browser_added() {
        assert_eq!(
            title_of_tab("(3) A video (live) - YouTube"),
            "A video (live)"
        );
        assert_eq!(
            title_of_tab("(99+) Song - Artist - YouTube Music"),
            "Song - Artist"
        );
        assert_eq!(title_of_tab("(2019) A film - YouTube"), "(2019) A film");
        assert_eq!(
            title_of_tab("(Official) A song - YouTube"),
            "(Official) A song"
        );
        assert_eq!(title_of_tab("YouTube"), "");
        assert_eq!(title_of_tab("(1) YouTube"), "");
        assert_eq!(title_of_tab("www.youtube.com/watch?v=abcdefghijk"), "");
    }

    /// Two visits to one video, a reload, a Short, and pages that are none of those.
    const CHROMIUM: [&str; 11] = [
        "CREATE TABLE urls (id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR)",
        "CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER, transition INTEGER, visit_duration INTEGER)",
        "INSERT INTO urls VALUES (1, 'https://www.youtube.com/watch?v=aaaaaaaaaaa', '(1) First - YouTube')",
        "INSERT INTO urls VALUES (2, 'https://www.youtube.com/shorts/bbbbbbbbbbb', 'Tiny - YouTube')",
        "INSERT INTO urls VALUES (3, 'https://www.youtube.com/', 'YouTube')",
        "INSERT INTO urls VALUES (4, 'https://www.youtube.com/embed/ccccccccccc', 'Framed')",
        // 2026-01-01T00:00:00Z is 1767225600 s after 1970.
        "INSERT INTO visits VALUES (1, 1, (1767225600 + 11644473600) * 1000000, 0, 9)",
        "INSERT INTO visits VALUES (2, 1, (1767225610 + 11644473600) * 1000000, 8, 9)",
        "INSERT INTO visits VALUES (3, 1, (1767312000 + 11644473600) * 1000000, 805306369, 9)",
        "INSERT INTO visits VALUES (4, 2, (1767315600 + 11644473600) * 1000000, 1, 9), (5, 3, 13411785600000000, 1, 9)",
        "INSERT INTO visits VALUES (6, 4, (1767315700 + 11644473600) * 1000000, 805306371, 9)",
    ];

    #[tokio::test]
    async fn a_chromium_history_gives_each_video_its_last_visit() {
        let dir = TempDir::new();
        let file = dir.0.join(CHROMIUM_FILE);
        test_db::create(&file, &CHROMIUM).await;
        // The folder the browser calls its profile works as well as the file in it.
        for picked in [file.as_path(), dir.0.as_path()] {
            let history = read_browser_history(picked, NOW).await.unwrap();
            assert_eq!(history.visits, 3);
            assert_eq!(history.oldest_visit, 1_767_225_600_000);
            assert_eq!(
                history.watches,
                [
                    Watch {
                        video_id: "bbbbbbbbbbb".into(),
                        title: "Tiny".into(),
                        watched_at: 1_767_315_600_000,
                        is_short: true,
                        ..Watch::default()
                    },
                    Watch {
                        video_id: "aaaaaaaaaaa".into(),
                        title: "First".into(),
                        watched_at: 1_767_312_000_000,
                        ..Watch::default()
                    },
                ]
            );
        }
    }

    #[tokio::test]
    async fn a_firefox_history_reads_its_own_clock() {
        let dir = TempDir::new();
        let file = dir.0.join(FIREFOX_FILE);
        test_db::create(
            &file,
            &[
                "CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR)",
                "CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, place_id INTEGER, visit_date INTEGER, visit_type INTEGER)",
                "INSERT INTO moz_places VALUES (1, 'https://music.youtube.com/watch?v=aaaaaaaaaaa', NULL)",
                "INSERT INTO moz_places VALUES (2, 'https://www.youtube.com/embed/bbbbbbbbbbb', 'Framed')",
                "INSERT INTO moz_historyvisits VALUES (1, 1, 1767225600000000, 1), (2, 2, 1767225600000000, 8)",
            ],
        )
        .await;
        let history = read_browser_history(&dir.0, NOW).await.unwrap();
        assert_eq!(history.watches.len(), 1);
        assert_eq!(history.watches[0].watched_at, 1_767_225_600_000);
        assert!(history.watches[0].is_music);
        let found = Found::from(history);
        assert_eq!(found.watches[0].title, "aaaaaaaaaaa");
    }

    #[tokio::test]
    async fn a_database_without_a_history_says_so() {
        let dir = TempDir::new();
        let other = dir.0.join("other.db");
        test_db::create(&other, &["CREATE TABLE notes (a)"]).await;
        assert!(matches!(
            read_browser_history(&other, NOW).await,
            Err(ImportError::InvalidFormat)
        ));
        let unwatched = dir.0.join(CHROMIUM_FILE);
        test_db::create(&unwatched, &CHROMIUM[..2]).await;
        assert!(matches!(
            read_browser_history(&unwatched, NOW).await,
            Err(ImportError::NoVideos)
        ));
        let empty = TempDir::new();
        assert!(matches!(
            read_browser_history(&empty.0, NOW).await,
            Err(ImportError::NoContent)
        ));
    }

    #[test]
    fn looked_up_details_replace_the_tab_title() {
        let mut watch = Watch {
            title: "The video before".into(),
            ..Watch::default()
        };
        fill_details(
            &mut watch,
            &crate::models::video::VideoMetadata {
                title: "The real one".into(),
                channel_name: "Artist - Topic".into(),
                channel_id: Some("UCa".into()),
                duration_seconds: Some(213),
                ..Default::default()
            },
        );
        assert_eq!(watch.title, "The real one");
        assert_eq!(watch.channel_name, "Artist");
        assert_eq!(watch.channel_id, "UCa");
        assert_eq!(watch.duration_seconds, 213);
    }
}

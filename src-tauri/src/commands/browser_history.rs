//! Importing the videos watched in a browser: list its profiles, read one and say what it holds, then
//! save it once the viewer agrees. Nothing is saved before that, and no address, title or path is logged.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;
use tauri::ipc::Channel;

use super::backup_files::{ImportOutcome, learn_from_import, not_saved};
use super::title_imports::ImportProgress;
use crate::api::http::bounded_join;
use crate::backup::build::now_ms;
use crate::backup::import::Found;
use crate::backup::import::browser::{self, BrowserHistory, compare, fill_details};
use crate::backup::import::browser_profiles::{self, BrowserProfile};
use crate::backup::import::save::save_found;
use crate::errors::{AppError, ErrorResponse};
#[cfg(target_os = "linux")]
use crate::linux_system::in_flatpak;
use crate::models::video::VideoMetadata;
use crate::services::recommendation_service::RecommendationService;
use crate::services::youtube_service::YoutubeService;

/// How many of the newest videos get their real title and channel, about what the engine learns from.
const LOOK_UP_AT_MOST: usize = 500;
const LOOK_UPS_AT_ONCE: usize = 4;
/// This many failures in a row mean `YouTube` can't be reached, not that the videos are gone.
const GIVE_UP_AFTER: usize = 12;

/// A history read and waiting for the viewer's answer. One at a time.
struct Session {
    id: u64,
    history: BrowserHistory,
    look_up: Vec<usize>,
}

static SESSION: LazyLock<Mutex<Option<Session>>> = LazyLock::new(|| Mutex::new(None));
static STOP_LOOKING_UP: AtomicBool = AtomicBool::new(false);

fn session() -> std::sync::MutexGuard<'static, Option<Session>> {
    SESSION
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserProfiles {
    pub profiles: Vec<BrowserProfile>,
    /// A Flatpak can't see the browsers' folders, so the viewer has to pick one.
    pub sandboxed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserHistoryPreview {
    pub session: u64,
    pub visits: usize,
    pub videos: usize,
    pub new_videos: usize,
    pub shorts: usize,
    pub songs: usize,
    /// Epoch milliseconds.
    pub oldest: u64,
    pub newest: u64,
    /// Videos whose title and channel the import will ask `YouTube` for.
    pub look_ups: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum BrowserHistoryRead {
    Read { preview: BrowserHistoryPreview },
    Failed { reason: &'static str },
}

#[cfg(not(target_os = "linux"))]
fn in_flatpak() -> bool {
    false
}

/// The browser profiles on this computer that keep a history.
#[tauri::command]
pub async fn browser_profiles() -> Result<BrowserProfiles, ErrorResponse> {
    if in_flatpak() {
        return Ok(BrowserProfiles {
            profiles: Vec::new(),
            sandboxed: true,
        });
    }
    let profiles = tokio::task::spawn_blocking(browser_profiles::browser_profiles)
        .await
        .map_err(|error| AppError::Internal(error.to_string()))?;
    Ok(BrowserProfiles {
        profiles,
        sandboxed: false,
    })
}

/// Reads a profile folder or a history file and says what importing it would add.
#[tauri::command]
pub async fn read_browser_history(
    path: String,
    pool: State<'_, SqlitePool>,
) -> Result<BrowserHistoryRead, ErrorResponse> {
    let now = now_ms();
    let read = match browser::read_browser_history(&PathBuf::from(path), now).await {
        Ok(history) => compare(&pool, &history).await.map(|c| (history, c)),
        Err(error) => Err(error),
    };
    let (history, comparison) = match read {
        Ok(read) => read,
        Err(error) => {
            tracing::info!(
                reason = error.reason(),
                "[import] browser history not readable"
            );
            return Ok(BrowserHistoryRead::Failed {
                reason: error.reason(),
            });
        }
    };
    let mut look_up = comparison.unknown;
    look_up.truncate(LOOK_UP_AT_MOST);
    let watches = &history.watches;
    let preview = BrowserHistoryPreview {
        session: now,
        visits: history.visits,
        videos: watches.len(),
        new_videos: comparison.new,
        shorts: watches.iter().filter(|w| w.is_short).count(),
        songs: watches.iter().filter(|w| w.is_music).count(),
        oldest: history.oldest_visit,
        newest: watches.first().map_or(0, |w| w.watched_at),
        look_ups: look_up.len(),
    };
    *session() = Some(Session {
        id: now,
        history,
        look_up,
    });
    Ok(BrowserHistoryRead::Read { preview })
}

/// Asks `YouTube` what the newest videos are. Stops early when the viewer says so or `YouTube` can't be
/// reached; what is missing keeps its tab title.
async fn look_up_details(
    held: &mut Session,
    youtube: &YoutubeService,
    on_progress: &Channel<ImportProgress>,
) {
    let total = held.look_up.len();
    let done = AtomicUsize::new(0);
    let failures = AtomicUsize::new(0);
    let wanted: Vec<(usize, String)> = held
        .look_up
        .iter()
        .map(|index| (*index, held.history.watches[*index].video_id.clone()))
        .collect();
    let _ = on_progress.send(ImportProgress { done: 0, total });
    let found: Vec<Option<(usize, VideoMetadata)>> =
        bounded_join(wanted, LOOK_UPS_AT_ONCE, |(index, id)| {
            let (done, failures) = (&done, &failures);
            async move {
                if STOP_LOOKING_UP.load(Ordering::Relaxed)
                    || failures.load(Ordering::Relaxed) >= GIVE_UP_AFTER
                {
                    return None;
                }
                let details = youtube.get_video_metadata(&id).await;
                if details.is_ok() {
                    failures.store(0, Ordering::Relaxed);
                } else {
                    failures.fetch_add(1, Ordering::Relaxed);
                }
                let done = done.fetch_add(1, Ordering::Relaxed) + 1;
                if done.is_multiple_of(5) || done == total {
                    let _ = on_progress.send(ImportProgress { done, total });
                }
                details.ok().map(|details| (index, details))
            }
        })
        .await;
    for (index, details) in found.into_iter().flatten() {
        fill_details(&mut held.history.watches[index], &details);
    }
}

/// Saves the history read in `session`.
#[tauri::command]
pub async fn import_browser_history(
    session: u64,
    on_progress: Channel<ImportProgress>,
    pool: State<'_, SqlitePool>,
    youtube: State<'_, YoutubeService>,
    recommendations: State<'_, RecommendationService>,
) -> Result<ImportOutcome, ErrorResponse> {
    let Some(mut held) = self::session().take().filter(|held| held.id == session) else {
        return Err(
            AppError::Validation("This browser history has to be read again".into()).into(),
        );
    };
    STOP_LOOKING_UP.store(false, Ordering::Relaxed);
    look_up_details(&mut held, &youtube, &on_progress).await;
    let mut saved = match save_found(&pool, &Found::from(held.history), now_ms()).await {
        Ok(saved) => saved,
        Err(error) => return Ok(not_saved(&error)),
    };
    // A tab title can belong to another video, so the engine learns only from what was looked up.
    saved
        .learn_from
        .retain(|video| !video.channel_name.is_empty());
    Ok(learn_from_import(saved, &recommendations).await)
}

/// Saves what is there without looking the rest up.
#[tauri::command]
pub fn stop_browser_history_lookup() {
    STOP_LOOKING_UP.store(true, Ordering::Relaxed);
}

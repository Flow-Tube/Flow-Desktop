//! iOS CarPlay, Widget backend, Siri AppIntents command bridge,
//! and headless Audio-Only Video playback.
//!
//! Pure resolution and data-contract helpers compile on all platforms under `#[cfg(test)]` so
//! `cargo test` validates channel matching, latest-video selection, and widget payload encoding
//! on non-macOS hosts as well. Native Objective-C calls live in `ios/FlowCarPlayBridge.m`.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;

use crate::errors::{AppError, ErrorResponse};
use crate::models::channel::ChannelItem;
use crate::models::music_stream::{MusicAudioQuality, MusicCodec, MusicStreamInfo};
use crate::models::search::SearchVideosRequest;
use crate::models::video::VideoSummary;
use crate::security::validation::{MAX_SEARCH_CHARS, search_query, validate_channel_id, validate_video_id};
use crate::services::music_service::MusicService;
use crate::services::youtube_service::YoutubeService;
use crate::streaming::hls;
use crate::streaming::proxy::StreamingManager;
use std::sync::atomic::{AtomicU64, Ordering};

#[cfg(target_os = "ios")]
use objc2::runtime::Bool;
#[cfg(target_os = "ios")]
use std::ffi::{CStr, CString, c_char};
#[cfg(target_os = "ios")]
use std::sync::OnceLock;
#[cfg(target_os = "ios")]
use std::time::Duration;
#[cfg(target_os = "ios")]
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "ios")]
use crate::ios_chrome::{on_main_thread, run_on_main};

#[cfg(target_os = "ios")]
const CARPLAY_EVENT: &str = "ios-carplay-event";
const SUBSCRIPTIONS_SETTING_KEY: &str = "subscriptions";

#[cfg(target_os = "ios")]
unsafe extern "C" {
    fn flow_carplay_set_callback(cb: extern "C" fn(*const c_char));
    fn flow_carplay_start_observing();
    fn flow_carplay_is_cold_background() -> Bool;
    fn flow_carplay_write_snapshot(json: *const c_char);
    fn flow_carplay_cache_artwork(url: *const c_char, item_id: *const c_char);
    fn flow_carplay_drain_commands() -> *mut c_char;
    fn flow_carplay_free_string(ptr: *mut c_char);
    fn flow_carplay_mark_command_handled(command_id: *const c_char, playing: Bool);
    fn flow_carplay_keep_music_awake(seconds: f64);
    fn flow_carplay_request_installed_widgets();
    fn flow_carplay_audio_open(
        url: *const c_char,
        start_seconds: f64,
        rate: f64,
        title: *const c_char,
        artist: *const c_char,
        artwork_url: *const c_char,
        can_next: Bool,
        can_prev: Bool,
    ) -> Bool;
    fn flow_carplay_audio_play();
    fn flow_carplay_audio_pause();
    fn flow_carplay_audio_seek(seconds: f64);
    fn flow_carplay_audio_set_rate(rate: f64);
    fn flow_carplay_audio_set_navigation(can_next: Bool, can_prev: Bool);
    fn flow_carplay_audio_set_segments(json: *const c_char);
    fn flow_carplay_audio_set_resume_rewind(seconds: f64, min_pause: f64);
    fn flow_carplay_audio_set_sleep(seconds: f64);
    fn flow_carplay_car_connected() -> Bool;
    fn flow_carplay_has_widgets() -> Bool;
    fn flow_carplay_shares_with_widgets() -> Bool;
    fn flow_carplay_audio_close();
    fn flow_carplay_audio_state_json() -> *mut c_char;
}

#[cfg(target_os = "ios")]
static APP: OnceLock<AppHandle> = OnceLock::new();

#[cfg(target_os = "ios")]
extern "C" fn on_native_event(json: *const c_char) {
    if json.is_null() {
        return;
    }
    // SAFETY: `FlowCarPlayBridge.m` passes a NUL-terminated UTF-8 string valid for this call.
    let text = unsafe { CStr::from_ptr(json) };
    if let (Some(app), Ok(payload)) = (
        APP.get(),
        serde_json::from_slice::<serde_json::Value>(text.to_bytes()),
    ) {
        let _ = app.emit(CARPLAY_EVENT, payload);
    }
}

#[cfg(target_os = "ios")]
fn ensure_registered(app: &AppHandle) {
    if APP.set(app.clone()).is_ok() {
        // SAFETY: function pointer lives for the lifetime of the process.
        unsafe {
            flow_carplay_set_callback(on_native_event);
            flow_carplay_start_observing();
        }
    }
}

#[cfg(target_os = "ios")]
fn c_string_clean(value: &str) -> CString {
    CString::new(value.replace('\0', "")).unwrap_or_else(|_| CString::new("").unwrap())
}

// --- Shared Widget / Siri Data Contracts ----------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetQuickPick {
    pub id: String,
    pub action: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub sf_symbol: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetChannelSummary {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub handle: Option<String>,
}

/// Mirrors `FlowVideoPick` in `ios/FlowCarPlayShared.swift`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetVideoPick {
    /// `"continue"` | `"latest"`
    pub role: String,
    pub video_id: String,
    pub title: String,
    pub channel_name: String,
    pub progress_fraction: f64,
    #[serde(default)]
    pub artwork_filename: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork_url: Option<String>,
}

/// Mirrors `FlowWidgetSnapshot` in `ios/FlowCarPlayShared.swift` field-for-field.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetSnapshotPayload {
    #[serde(default = "default_snapshot_version")]
    pub version: u32,
    /// `"music"` | `"video"` | `"audioVideo"` | `"none"`
    pub kind: String,
    pub item_id: Option<String>,
    pub title: String,
    pub subtitle: String,
    pub album: Option<String>,
    pub is_playing: bool,
    pub audio_only: bool,
    pub is_liked: bool,
    pub shuffle_enabled: bool,
    pub can_go_next: bool,
    pub can_go_previous: bool,
    pub elapsed_seconds: f64,
    pub duration_seconds: f64,
    pub updated_at_ms: i64,
    /// Filename inside the shared App Group `artwork/` folder (set automatically when `artwork_url` is given).
    pub artwork_filename: Option<String>,
    /// Optional remote URL used by native side to cache a resized JPEG for WidgetKit (not required by SwiftUI).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork_url: Option<String>,
    #[serde(default)]
    pub quick_picks: Vec<WidgetQuickPick>,
    #[serde(default)]
    pub subscribed_channels: Vec<WidgetChannelSummary>,
    #[serde(default)]
    pub video_picks: Vec<WidgetVideoPick>,
    #[serde(default)]
    pub playback_rate: Option<f64>,
    #[serde(default)]
    pub is_loading: bool,
    #[serde(default)]
    pub notice: Option<String>,
}

fn default_snapshot_version() -> u32 {
    1
}

/// Mirrors `FlowWidgetCommandPayload` in `ios/FlowCarPlayShared.swift`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetCommandPayload {
    pub id: String,
    #[serde(rename = "type")]
    pub command_type: String,
    #[serde(default)]
    pub channel_query: Option<String>,
    #[serde(default)]
    pub channel_id: Option<String>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub audio_only: Option<bool>,
    #[serde(default)]
    pub video_id: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub seconds: Option<f64>,
    #[serde(default)]
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedVideoTarget {
    pub video_id: String,
    pub title: String,
    pub channel_name: String,
    pub channel_id: Option<String>,
    pub thumbnail_url: Option<String>,
    pub duration_seconds: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudioOnlyState {
    pub active: bool,
    pub playing: bool,
    pub waiting: bool,
    pub ready: bool,
    pub time: f64,
    pub duration: f64,
    pub rate: f64,
    pub ended: bool,
    pub error: Option<String>,
}

/// A SponsorBlock segment the native player acts on by itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListeningSegment {
    pub uuid: String,
    pub start: f64,
    pub end: f64,
    /// `"skip"` | `"skip_once"` | `"mute"`
    pub action: String,
}

/// What Settings says about the car and the widgets.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CarPlayStatus {
    pub connected: bool,
    /// Whether this copy of the app has widgets at all; sideloading tools can remove them.
    pub has_widgets: bool,
    /// Whether the app and its widgets share an app group, without which the widgets stay empty.
    pub shares_with_widgets: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioOnlySessionInfo {
    pub video_id: String,
    pub stream_url: String,
    pub mime_type: String,
    pub duration_seconds: Option<u64>,
}

/// Sanitizes an item ID identically to `FlowSanitizeItemID` in `FlowCarPlayBridge.m`.
pub fn artwork_filename_for(item_id: &str) -> String {
    let mut out = String::with_capacity(item_id.len().min(64) + 4);
    for ch in item_id.chars().take(64) {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    if out.is_empty() {
        out.push_str("current");
    }
    out.push_str(".jpg");
    out
}

// --- Channel & Latest-Video Resolution (Pure + Async) ---------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredSubscription {
    id: String,
    name: String,
    #[serde(default)]
    handle: Option<String>,
}

fn normalize_query(value: &str) -> String {
    value
        .trim()
        .trim_start_matches('@')
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Ranks saved subscriptions against `query` (exact > handle > prefix > substring).
fn match_subscription<'a>(
    subscriptions: &'a [StoredSubscription],
    query: &str,
) -> Option<&'a StoredSubscription> {
    let needle = normalize_query(query);
    if needle.is_empty() {
        return None;
    }

    let mut best: Option<(u8, usize, &'a StoredSubscription)> = None;
    for sub in subscriptions {
        let name = normalize_query(&sub.name);
        let handle = sub.handle.as_deref().map(normalize_query).unwrap_or_default();

        let score = if name == needle || (!handle.is_empty() && handle == needle) {
            100
        } else if name.starts_with(&needle) || (!handle.is_empty() && handle.starts_with(&needle)) {
            80
        } else if name.contains(&needle) || (!handle.is_empty() && handle.contains(&needle)) {
            60
        } else if needle.contains(&name) && name.len() >= 3 {
            40
        } else {
            0
        };

        if score == 0 {
            continue;
        }
        let penalty = name.len().abs_diff(needle.len());
        match best {
            Some((best_score, best_penalty, _))
                if score < best_score || (score == best_score && penalty >= best_penalty) => {}
            _ => best = Some((score, penalty, sub)),
        }
    }
    best.map(|(_, _, sub)| sub)
}

fn is_regular_playable_video(video: &VideoSummary) -> bool {
    !video.id.is_empty() && !video.is_short && !video.is_upcoming && !video.is_members_only
}

/// Picks the newest playable regular video from a channel's Videos/Home tab items.
/// Falls back to any non-upcoming, non-members-only video if only Shorts/streams exist.
pub fn pick_latest_playable_video(items: &[ChannelItem]) -> Option<VideoSummary> {
    let mut fallback: Option<VideoSummary> = None;
    for item in items {
        if let ChannelItem::Video(video) = item {
            if is_regular_playable_video(video) {
                return Some(video.clone());
            }
            if fallback.is_none()
                && !video.id.is_empty()
                && !video.is_upcoming
                && !video.is_members_only
            {
                fallback = Some(video.clone());
            }
        }
    }
    fallback
}

/// Picks the best playable video from a YouTube search response.
pub fn pick_best_search_video(items: &[VideoSummary]) -> Option<VideoSummary> {
    items
        .iter()
        .find(|v| is_regular_playable_video(v))
        .or_else(|| items.iter().find(|v| !v.id.is_empty() && !v.is_upcoming && !v.is_members_only))
        .cloned()
}

fn to_resolved_target(
    video: VideoSummary,
    fallback_channel_name: Option<&str>,
    fallback_channel_id: Option<&str>,
) -> ResolvedVideoTarget {
    let channel_name = if video.channel_name.trim().is_empty() {
        fallback_channel_name.unwrap_or_default().to_string()
    } else {
        video.channel_name
    };
    ResolvedVideoTarget {
        video_id: video.id,
        title: video.title,
        channel_name,
        channel_id: video
            .channel_id
            .or_else(|| fallback_channel_id.map(str::to_string)),
        thumbnail_url: video.thumbnail_url,
        duration_seconds: video.duration_seconds,
    }
}

async fn load_stored_subscriptions(pool: &SqlitePool) -> Vec<StoredSubscription> {
    let Ok(Some(raw)) = crate::db::settings::get_setting(pool, SUBSCRIPTIONS_SETTING_KEY).await
    else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<StoredSubscription>>(&raw).unwrap_or_default()
}

/// Validates the inputs for channel resolution: an explicit valid `channel_id` takes precedence
/// and allows `channel_query` to be empty; otherwise a non-empty sanitized query is required.
fn validate_channel_lookup(
    channel_query: &str,
    channel_id: Option<&str>,
) -> Result<(Option<String>, Option<String>), AppError> {
    let explicit_id = channel_id
        .map(str::trim)
        .filter(|id| validate_channel_id(id).is_ok())
        .map(str::to_string);
    let clean_query = if channel_query.trim().is_empty() {
        if explicit_id.is_none() {
            return Err(search_query(channel_query, MAX_SEARCH_CHARS).unwrap_err());
        }
        None
    } else {
        Some(search_query(channel_query, MAX_SEARCH_CHARS)?)
    };
    Ok((explicit_id, clean_query))
}

/// Resolves the newest playable video for a spoken/requested YouTube channel (e.g. "Fireship").
///
/// Lookup order:
/// 1. Explicit `channel_id` if provided and valid.
/// 2. Subscribed channel in local SQLite settings (exact / handle / prefix / substring match).
/// 3. Innertube channel search (`content_type = "channel"`).
/// 4. Direct video search fallback if YouTube returned no channel card.
#[tauri::command]
pub async fn ios_carplay_resolve_channel_latest(
    channel_query: String,
    channel_id: Option<String>,
    youtube_service: State<'_, YoutubeService>,
    pool: State<'_, SqlitePool>,
) -> Result<ResolvedVideoTarget, ErrorResponse> {
    let (mut resolved_id, clean_query_opt) =
        validate_channel_lookup(&channel_query, channel_id.as_deref())
            .map_err(ErrorResponse::from)?;
    let clean_query = clean_query_opt.unwrap_or_default();
    let mut resolved_name: Option<String> = None;

    if resolved_id.is_none() {
        let subs = load_stored_subscriptions(&pool).await;
        if let Some(sub) = match_subscription(&subs, &clean_query) {
            if validate_channel_id(&sub.id).is_ok() {
                resolved_id = Some(sub.id.clone());
                resolved_name = Some(sub.name.clone());
            }
        }
    }

    if resolved_id.is_none() {
        let search = youtube_service
            .search_videos(SearchVideosRequest {
                query: clean_query.clone(),
                content_type: Some("channel".to_string()),
                ..SearchVideosRequest::default()
            })
            .await
            .map_err(ErrorResponse::from)?;

        let needle = normalize_query(&clean_query);
        let best_channel = search
            .channels
            .iter()
            .max_by_key(|ch| {
                let name = normalize_query(&ch.name);
                let handle = ch.handle.as_deref().map(normalize_query).unwrap_or_default();
                if name == needle || (!handle.is_empty() && handle == needle) {
                    100
                } else if name.starts_with(&needle) || (!handle.is_empty() && handle.starts_with(&needle)) {
                    80
                } else if name.contains(&needle) {
                    60
                } else {
                    10
                }
            });

        if let Some(ch) = best_channel {
            if validate_channel_id(&ch.channel_id).is_ok() {
                resolved_id = Some(ch.channel_id.clone());
                resolved_name = Some(ch.name.clone());
            }
        } else if let Some(video) = pick_best_search_video(&search.items) {
            return Ok(to_resolved_target(video, Some(&clean_query), None));
        }
    }

    let Some(target_channel_id) = resolved_id else {
        return Err(ErrorResponse::from(AppError::ContentNotAvailable(format!(
            "No YouTube channel found for \"{clean_query}\""
        ))));
    };

    let page = youtube_service
        .get_channel_page(&target_channel_id)
        .await
        .map_err(ErrorResponse::from)?;

    let channel_name = if !page.details.name.trim().is_empty() {
        page.details.name.clone()
    } else {
        resolved_name.unwrap_or_else(|| clean_query.clone())
    };

    // Prefer the dedicated "videos" tab (reverse chronological order: newest upload first).
    let videos_tab = page
        .details
        .tabs
        .iter()
        .find(|tab| tab.kind.eq_ignore_ascii_case("videos"));

    if let Some(tab) = videos_tab {
        if let Ok(tab_response) = youtube_service
            .get_channel_tab(&target_channel_id, tab.params.clone(), None, None)
            .await
        {
            if let Some(video) = pick_latest_playable_video(&tab_response.items) {
                return Ok(to_resolved_target(
                    video,
                    Some(&channel_name),
                    Some(&target_channel_id),
                ));
            }
        }
    }

    if let Some(video) = pick_latest_playable_video(&page.home.items) {
        return Ok(to_resolved_target(
            video,
            Some(&channel_name),
            Some(&target_channel_id),
        ));
    }

    Err(ErrorResponse::from(AppError::ContentNotAvailable(format!(
        "No playable videos found on channel \"{channel_name}\""
    ))))
}

/// Resolves the top playable video for a free-text search query (used for "play X audio only").
#[tauri::command]
pub async fn ios_carplay_resolve_video_search(
    query: String,
    youtube_service: State<'_, YoutubeService>,
) -> Result<ResolvedVideoTarget, ErrorResponse> {
    let clean_query = search_query(&query, MAX_SEARCH_CHARS).map_err(ErrorResponse::from)?;
    let search = youtube_service
        .search_videos(SearchVideosRequest {
            query: clean_query.clone(),
            content_type: Some("video".to_string()),
            ..SearchVideosRequest::default()
        })
        .await
        .map_err(ErrorResponse::from)?;

    let Some(video) = pick_best_search_video(&search.items) else {
        return Err(ErrorResponse::from(AppError::ContentNotAvailable(format!(
            "No playable video found for \"{clean_query}\""
        ))));
    };
    Ok(to_resolved_target(video, None, None))
}

/// Counts opens and closes, so a stream that resolves after a newer request is not played over it.
static AUDIO_ONLY_REQUEST: AtomicU64 = AtomicU64::new(0);

/// The local address of a video's sound, as a playlist where `AVPlayer` needs one.
async fn local_audio(info: &MusicStreamInfo, streaming_manager: &StreamingManager) -> String {
    let token = uuid::Uuid::new_v4().to_string();
    let content_type = info
        .mime_type
        .split(';')
        .next()
        .unwrap_or("audio/mp4")
        .to_string();
    streaming_manager.register_music_stream(
        &info.video_id,
        token.clone(),
        info.audio_url.clone(),
        content_type,
        info.user_agent.clone(),
    );
    let port = streaming_manager.get_port();
    let media = format!("/stream/{token}");
    let mut stream_url = format!("http://127.0.0.1:{port}{media}");
    if hls::SERVE_AAC_AS_HLS
        && info.mime_type.starts_with("audio/mp4")
        && let Some(playlist) = hls::aac_playlist(port, &media).await
    {
        let hls_token = uuid::Uuid::new_v4().to_string();
        streaming_manager.register_inline_session(
            hls_token.clone(),
            playlist.into_bytes(),
            "application/vnd.apple.mpegurl".into(),
        );
        stream_url = format!("http://127.0.0.1:{port}/stream/{hls_token}");
    }
    stream_url
}

/// Resolves an audio-only stream for any YouTube video (preferring hardware-decoded AAC on iOS)
/// and starts the headless native `AVPlayer` without touching MusicBrain or music history.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ios_carplay_audio_only_open(
    video_id: String,
    start_seconds: f64,
    rate: f64,
    title: String,
    artist: String,
    artwork_url: Option<String>,
    can_next: bool,
    can_prev: bool,
    music: State<'_, MusicService>,
    streaming_manager: State<'_, StreamingManager>,
) -> Result<AudioOnlySessionInfo, ErrorResponse> {
    validate_video_id(&video_id).map_err(ErrorResponse::from)?;
    let request = AUDIO_ONLY_REQUEST.fetch_add(1, Ordering::AcqRel) + 1;

    let info = match music
        .resolve_stream(&video_id, MusicAudioQuality::High, MusicCodec::Aac)
        .await
    {
        Ok(aac) => aac,
        Err(_) => music
            .resolve_stream(&video_id, MusicAudioQuality::High, MusicCodec::Any)
            .await
            .map_err(ErrorResponse::from)?,
    };

    let live = crate::ios_live_radio::local_playlist(&info, &streaming_manager);
    // A live stream starts where it is now, not where it was left.
    let start_seconds = if live.is_some() { 0.0 } else { start_seconds };
    let stream_url = match live {
        Some(playlist) => playlist,
        None => local_audio(&info, &streaming_manager).await,
    };

    #[cfg(target_os = "ios")]
    {
        let url_clone = stream_url.clone();
        let art = artwork_url.unwrap_or_default();
        // Longer than it ever takes, but an app iOS has just started may be busy for a while.
        let opened = on_main_thread(Duration::from_secs(10), move || {
            if AUDIO_ONLY_REQUEST.load(Ordering::Acquire) != request {
                return false;
            }
            crate::ios_player::yield_to_audio_only();
            let c_url = c_string_clean(&url_clone);
            let c_title = c_string_clean(&title);
            let c_artist = c_string_clean(&artist);
            let c_art = c_string_clean(&art);
            // SAFETY: main thread, all C strings live for the duration of the call.
            unsafe {
                flow_carplay_audio_open(
                    c_url.as_ptr(),
                    start_seconds,
                    rate,
                    c_title.as_ptr(),
                    c_artist.as_ptr(),
                    c_art.as_ptr(),
                    Bool::new(can_next),
                    Bool::new(can_prev),
                )
                .as_bool()
            }
        })
        .map_err(|msg| ErrorResponse::from(AppError::Internal(msg)))?;
        if !opened {
            return Err(ErrorResponse::from(AppError::Streaming(
                "Could not start native audio-only playback".to_string(),
            )));
        }
    }

    #[cfg(not(target_os = "ios"))]
    let _ = (request, start_seconds, rate, title, artist, artwork_url, can_next, can_prev);

    Ok(AudioOnlySessionInfo {
        video_id,
        stream_url,
        mime_type: info.mime_type,
        duration_seconds: info.approx_duration_ms.map(|ms| ms / 1000),
    })
}

// --- Native iOS Widget / Audio-Only Control Commands --------

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_init(app: AppHandle) {
    ensure_registered(&app);
}

/// Whether the app was cold-launched in the background and has never been active on screen yet.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_is_cold_background() -> bool {
    // SAFETY: dispatches safely to the main queue inside Objective-C.
    unsafe { flow_carplay_is_cold_background().as_bool() }
}

/// Fetches the picture for the widgets and says which file it will be.
#[cfg(target_os = "ios")]
fn cache_artwork(url: &str, item_id: &str) -> Option<String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return None;
    }
    let c_url = c_string_clean(url);
    let c_id = c_string_clean(item_id);
    // SAFETY: Obj-C copies both strings immediately and downloads on NSURLSession.
    unsafe { flow_carplay_cache_artwork(c_url.as_ptr(), c_id.as_ptr()) };
    Some(artwork_filename_for(item_id))
}

/// The page has carried out this command; the intent that sent it may finish and the app rest again.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_command_handled(id: String, playing: bool) {
    let c_id = c_string_clean(&id);
    // SAFETY: the string lives for the synchronous call.
    unsafe { flow_carplay_mark_command_handled(c_id.as_ptr(), Bool::new(playing)) };
}

/// Keeps the app/WebView awake briefly during background music track transitions or recovery.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_keep_music_awake(seconds: f64) {
    // SAFETY: dispatches to the main queue inside Objective-C.
    unsafe { flow_carplay_keep_music_awake(seconds) };
}

/// Asks which widgets are in use; the answer is a `widgetsInstalled` event.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_request_installed_widgets() {
    // SAFETY: takes nothing; WidgetKit answers on a queue of its own.
    unsafe { flow_carplay_request_installed_widgets() };
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_write_snapshot(app: AppHandle, mut snapshot: WidgetSnapshotPayload) -> Result<(), String> {
    ensure_registered(&app);
    if let (Some(url), Some(item_id)) = (snapshot.artwork_url.take(), snapshot.item_id.as_deref()) {
        snapshot.artwork_filename = cache_artwork(&url, item_id);
    }
    for pick in &mut snapshot.video_picks {
        if let Some(url) = pick.artwork_url.take() {
            pick.artwork_filename = cache_artwork(&url, &pick.video_id);
        }
    }
    let json = serde_json::to_string(&snapshot).map_err(|e| e.to_string())?;
    let c_json = c_string_clean(&json);
    // SAFETY: `c_json` is NUL-terminated and valid for the synchronous write.
    unsafe { flow_carplay_write_snapshot(c_json.as_ptr()) };
    Ok(())
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_drain_commands(app: AppHandle) -> Vec<WidgetCommandPayload> {
    ensure_registered(&app);
    // SAFETY: returns a malloc'd UTF-8 JSON string freed right after copying.
    let ptr = unsafe { flow_carplay_drain_commands() };
    if ptr.is_null() {
        return Vec::new();
    }
    let parsed = unsafe {
        let text = CStr::from_ptr(ptr).to_string_lossy().into_owned();
        flow_carplay_free_string(ptr);
        serde_json::from_str::<Vec<WidgetCommandPayload>>(&text).unwrap_or_default()
    };
    parsed
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_play() {
    run_on_main(|| unsafe { flow_carplay_audio_play() });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_pause() {
    run_on_main(|| unsafe { flow_carplay_audio_pause() });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_seek(seconds: f64) {
    run_on_main(move || unsafe { flow_carplay_audio_seek(seconds) });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_set_rate(rate: f64) {
    run_on_main(move || unsafe { flow_carplay_audio_set_rate(rate) });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_set_navigation(can_next: bool, can_prev: bool) {
    run_on_main(move || unsafe { flow_carplay_audio_set_navigation(Bool::new(can_next), Bool::new(can_prev)) });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_set_segments(segments: Vec<ListeningSegment>) -> Result<(), String> {
    let json = c_string_clean(&serde_json::to_string(&segments).map_err(|e| e.to_string())?);
    // SAFETY: main thread; the string lives for the synchronous call.
    run_on_main(move || unsafe { flow_carplay_audio_set_segments(json.as_ptr()) });
    Ok(())
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_set_resume_rewind(seconds: f64, min_pause_seconds: f64) {
    run_on_main(move || unsafe { flow_carplay_audio_set_resume_rewind(seconds, min_pause_seconds) });
}

/// `None` takes the sleep timer back.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_set_sleep(seconds: Option<f64>) {
    let seconds = seconds.map_or(-1.0, |seconds| seconds.max(0.0));
    run_on_main(move || unsafe { flow_carplay_audio_set_sleep(seconds) });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn ios_carplay_status() -> Result<CarPlayStatus, String> {
    // SAFETY: main thread; all three only read.
    on_main_thread(Duration::from_secs(5), || unsafe {
        CarPlayStatus {
            connected: flow_carplay_car_connected().as_bool(),
            has_widgets: flow_carplay_has_widgets().as_bool(),
            shares_with_widgets: flow_carplay_shares_with_widgets().as_bool(),
        }
    })
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_carplay_audio_only_close() {
    AUDIO_ONLY_REQUEST.fetch_add(1, Ordering::AcqRel);
    run_on_main(|| unsafe { flow_carplay_audio_close() });
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn ios_carplay_audio_only_state() -> Result<AudioOnlyState, String> {
    on_main_thread(Duration::from_millis(500), || {
        // SAFETY: main thread; returns malloc'd JSON string.
        let ptr = unsafe { flow_carplay_audio_state_json() };
        if ptr.is_null() {
            return AudioOnlyState::default();
        }
        unsafe {
            let text = CStr::from_ptr(ptr).to_string_lossy().into_owned();
            flow_carplay_free_string(ptr);
            serde_json::from_str::<AudioOnlyState>(&text).unwrap_or_default()
        }
    })
}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_init() {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_is_cold_background() -> bool {
    false
}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_write_snapshot(_snapshot: WidgetSnapshotPayload) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_drain_commands() -> Vec<WidgetCommandPayload> {
    Vec::new()
}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_command_handled(_id: String, _playing: bool) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_keep_music_awake(_seconds: f64) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_request_installed_widgets() {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_play() {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_pause() {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_seek(_seconds: f64) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_set_rate(_rate: f64) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_set_navigation(_can_next: bool, _can_prev: bool) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_set_segments(_segments: Vec<ListeningSegment>) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_set_resume_rewind(_seconds: f64, _min_pause_seconds: f64) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_set_sleep(_seconds: Option<f64>) {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub async fn ios_carplay_status() -> Result<CarPlayStatus, String> {
    Ok(CarPlayStatus::default())
}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub fn ios_carplay_audio_only_close() {}

#[cfg(not(target_os = "ios"))]
#[tauri::command]
pub async fn ios_carplay_audio_only_state() -> Result<AudioOnlyState, String> {
    Ok(AudioOnlyState::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sub(id: &str, name: &str, handle: Option<&str>) -> StoredSubscription {
        StoredSubscription {
            id: id.to_string(),
            name: name.to_string(),
            handle: handle.map(str::to_string),
        }
    }

    fn video(id: &str, title: &str, short: bool, upcoming: bool, members: bool) -> VideoSummary {
        VideoSummary {
            id: id.to_string(),
            title: title.to_string(),
            channel_name: "Fireship".to_string(),
            is_short: short,
            is_upcoming: upcoming,
            is_members_only: members,
            ..VideoSummary::default()
        }
    }

    #[test]
    fn subscription_matching_prefers_exact_and_handle() {
        let subs = vec![
            sub("UC_extra", "Fireship Clips", Some("@fireshipclips")),
            sub("UC_main", "Fireship", Some("@Fireship")),
            sub("UC_other", "The PrimeTime", Some("@ThePrimeTimeagen")),
        ];
        assert_eq!(match_subscription(&subs, "fireship").map(|s| s.id.as_str()), Some("UC_main"));
        assert_eq!(match_subscription(&subs, "@fireshipclips").map(|s| s.id.as_str()), Some("UC_extra"));
        assert_eq!(match_subscription(&subs, "PrimeTime").map(|s| s.id.as_str()), Some("UC_other"));
        assert!(match_subscription(&subs, "Veritasium").is_none());
    }

    #[test]
    fn picks_latest_regular_playable_video_skipping_shorts_and_premieres() {
        let items = vec![
            ChannelItem::Video(video("prem1", "Upcoming Premiere", false, true, false)),
            ChannelItem::Video(video("short1", "Quick Short", true, false, false)),
            ChannelItem::Video(video("mem1", "Members Only", false, false, true)),
            ChannelItem::Video(video("vid1", "Rust in 100 Seconds", false, false, false)),
            ChannelItem::Video(video("vid2", "Older Video", false, false, false)),
        ];
        let picked = pick_latest_playable_video(&items).expect("should pick first playable regular video");
        assert_eq!(picked.id, "vid1");
    }

    #[test]
    fn falls_back_to_short_when_channel_has_only_shorts() {
        let items = vec![
            ChannelItem::Video(video("short1", "Only Short", true, false, false)),
        ];
        let picked = pick_latest_playable_video(&items).expect("should fall back to playable short");
        assert_eq!(picked.id, "short1");
    }

    #[test]
    fn artwork_filename_matches_objc_sanitizer() {
        assert_eq!(artwork_filename_for("dQw4w9WgXcQ"), "dQw4w9WgXcQ.jpg");
        assert_eq!(artwork_filename_for("local:track/1"), "local_track_1.jpg");
        assert_eq!(artwork_filename_for(""), "current.jpg");
    }

    #[test]
    fn validate_channel_lookup_allows_empty_query_with_explicit_channel_id() {
        let (id, query) = validate_channel_lookup("", Some("UCsBjURrdU234nU351gVEfTA")).unwrap();
        assert_eq!(id.as_deref(), Some("UCsBjURrdU234nU351gVEfTA"));
        assert_eq!(query, None);

        let (id2, query2) = validate_channel_lookup("  Fireship  ", None).unwrap();
        assert_eq!(id2, None);
        assert_eq!(query2.as_deref(), Some("Fireship"));

        assert!(validate_channel_lookup("   ", None).is_err());
        assert!(validate_channel_lookup("", Some("   ")).is_err());
    }

    #[test]
    fn widget_command_json_roundtrips_with_swift_schema() {
        let json = r#"{
            "id": "cmd-1",
            "type": "playLatestChannelVideo",
            "channelQuery": "Fireship",
            "channelId": null,
            "query": null,
            "audioOnly": true,
            "seconds": -15,
            "createdAtMs": 1766500000000
        }"#;
        let parsed: WidgetCommandPayload = serde_json::from_str(json).expect("valid Swift command JSON");
        assert_eq!(parsed.command_type, "playLatestChannelVideo");
        assert_eq!(parsed.channel_query.as_deref(), Some("Fireship"));
        assert_eq!(parsed.audio_only, Some(true));
        assert_eq!(parsed.seconds, Some(-15.0));
        assert_eq!(parsed.video_id, None);
    }
}

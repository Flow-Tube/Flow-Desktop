//! Notifications on iOS: new uploads with their thumbnail, the permission for them, and the video a tap
//! opens. The system calls are in `ios/FlowNotifications.m`, which `build.rs` compiles for iOS.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
#[cfg(target_os = "ios")]
use std::ffi::{CStr, CString, c_char};
#[cfg(target_os = "ios")]
use std::path::PathBuf;
#[cfg(target_os = "ios")]
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "ios")]
use crate::ios_chrome::run_on_main;
#[cfg(target_os = "ios")]
use crate::ios_glass::player::to_c_string;
#[cfg(target_os = "ios")]
use crate::services::notification_service::{ACTIVATE_NOTIFICATION_EVENT, PendingNotification};

/// A slow picture must not hold back the notification, least of all in the background.
#[cfg(target_os = "ios")]
const THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(5);

/// Emitted when the user triggers a quick action on a system upload notification.
#[cfg(target_os = "ios")]
pub const NOTIFICATION_ACTION_EVENT: &str = "notifications://action";
/// Emitted when the user taps a local "new version available" notification.
#[cfg(target_os = "ios")]
pub const UPDATE_NOTIFICATION_TAPPED_EVENT: &str = "notifications://update";
/// Emitted when the user taps a download notification.
#[cfg(target_os = "ios")]
pub const DOWNLOAD_NOTIFICATION_TAPPED_EVENT: &str = "notifications://download";

const LIVE_MIN_INTERVAL: Duration = Duration::from_secs(1);
const LIVE_UNKNOWN_INTERVAL: Duration = Duration::from_secs(2);
const FALLBACK_MIN_INTERVAL: Duration = Duration::from_secs(4);

#[cfg(target_os = "ios")]
unsafe extern "C" {
    fn flow_notifications_start(tapped: extern "C" fn(*const c_char));
    fn flow_notifications_set_action_handler(triggered: extern "C" fn(*const c_char));
    fn flow_notifications_set_language(german: std::ffi::c_int);
    fn flow_notifications_set_update_tap(tapped: extern "C" fn(*const c_char));
    fn flow_notifications_set_download_tap(tapped: extern "C" fn(*const c_char));
    fn flow_notifications_ask();
    fn flow_notifications_post(json: *const c_char);
    fn flow_notifications_post_update(json: *const c_char);
    fn flow_notifications_update_download(json: *const c_char);
    fn flow_notifications_post_simple(title: *const c_char, body: *const c_char);
}

#[cfg(target_os = "ios")]
static APP: OnceLock<AppHandle> = OnceLock::new();
/// The video of the last tap until the page takes it, which can be long after when the tap starts the app.
#[cfg(target_os = "ios")]
static TAPPED: Mutex<Option<String>> = Mutex::new(None);
/// The JSON payload of the last quick action triggered from a system notification.
#[cfg(target_os = "ios")]
static PENDING_ACTION: Mutex<Option<String>> = Mutex::new(None);
/// The release tag of the last update notification tap until the page takes it.
#[cfg(target_os = "ios")]
static TAPPED_UPDATE: Mutex<Option<String>> = Mutex::new(None);
#[cfg(target_os = "ios")]
static TAPPED_DOWNLOAD: Mutex<Option<String>> = Mutex::new(None);
static DOWNLOAD_NOTIFS_ENABLED: AtomicBool = AtomicBool::new(true);
static DOWNLOAD_NOTIFS_GERMAN: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "ios")]
extern "C" fn tapped(video_id: *const c_char) {
    if video_id.is_null() {
        return;
    }
    // SAFETY: a C string that lives for the length of this call.
    let video_id = unsafe { CStr::from_ptr(video_id) }.to_string_lossy().into_owned();
    if let Ok(mut held) = TAPPED.lock() {
        *held = Some(video_id.clone());
    }
    if let Some(app) = APP.get() {
        let _ = app.emit(ACTIVATE_NOTIFICATION_EVENT, video_id);
    }
}

#[cfg(target_os = "ios")]
extern "C" fn update_tapped(tag: *const c_char) {
    if tag.is_null() {
        return;
    }
    // SAFETY: a C string that lives for the length of this call.
    let tag = unsafe { CStr::from_ptr(tag) }.to_string_lossy().into_owned();
    if let Ok(mut held) = TAPPED_UPDATE.lock() {
        *held = Some(tag.clone());
    }
    if let Some(app) = APP.get() {
        let _ = app.emit(UPDATE_NOTIFICATION_TAPPED_EVENT, tag);
    }
}

#[cfg(target_os = "ios")]
extern "C" fn download_tapped(download_id: *const c_char) {
    if download_id.is_null() { return; }
    let id = unsafe { CStr::from_ptr(download_id) }.to_string_lossy().into_owned();
    if let Ok(mut held) = TAPPED_DOWNLOAD.lock() { *held = Some(id.clone()); }
    if let Some(app) = APP.get() { let _ = app.emit(DOWNLOAD_NOTIFICATION_TAPPED_EVENT, id); }
}

#[cfg(target_os = "ios")]
extern "C" fn action_triggered(payload: *const c_char) {
    if payload.is_null() {
        return;
    }
    // SAFETY: a C string that lives for the length of this call.
    let payload = unsafe { CStr::from_ptr(payload) }.to_string_lossy().into_owned();
    if let Ok(mut held) = PENDING_ACTION.lock() {
        *held = Some(payload.clone());
    }
    if let Some(app) = APP.get() {
        let _ = app.emit(NOTIFICATION_ACTION_EVENT, payload);
    }
}

/// Called from the app's setup, which runs while iOS launches it.
#[cfg(target_os = "ios")]
pub(crate) fn start(app: &AppHandle) {
    let _ = APP.set(app.clone());
    // SAFETY: on the main thread, with functions that live as long as the program.
    run_on_main(|| unsafe {
        flow_notifications_start(tapped);
        flow_notifications_set_action_handler(action_triggered);
        flow_notifications_set_update_tap(update_tapped);
        flow_notifications_set_download_tap(download_tapped);
    });
}

/// Asks for the permission when the app is on screen and iOS has not asked before.
#[cfg(target_os = "ios")]
pub(crate) fn ask_permission() {
    // SAFETY: on the main thread.
    run_on_main(|| unsafe { flow_notifications_ask() });
}

/// The video of the notification that was tapped, once.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_take_notification_tap() -> Option<String> {
    TAPPED.lock().ok().and_then(|mut held| held.take())
}

/// The JSON payload of the notification quick action that was triggered, once.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_take_notification_action() -> Option<String> {
    PENDING_ACTION.lock().ok().and_then(|mut held| held.take())
}

/// The release tag of the update notification that was tapped, once.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_take_update_notification_tap() -> Option<String> {
    TAPPED_UPDATE.lock().ok().and_then(|mut held| held.take())
}

/// The download id of the download notification that was tapped, once.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_take_download_notification_tap() -> Option<String> {
    TAPPED_DOWNLOAD.lock().ok().and_then(|mut held| held.take())
}

/// Syncs the user's download notification preference and app language from Settings.
#[cfg(target_os = "ios")]
#[tauri::command]
pub fn ios_set_download_notifications_config(enabled: bool, language: Option<String>) {
    DOWNLOAD_NOTIFS_ENABLED.store(enabled, Ordering::Release);
    if let Some(lang) = language {
        let german = lang.to_ascii_lowercase().starts_with("de");
        DOWNLOAD_NOTIFS_GERMAN.store(german, Ordering::Release);
        run_on_main(move || unsafe { flow_notifications_set_language(i32::from(german)) });
    }
}

/// Posts a local notification announcing a new app version.
#[cfg(target_os = "ios")]
pub(crate) fn post_update(tag: &str, title: &str, body: &str) {
    let spec = json!({ "tag": tag, "title": title, "body": body });
    match to_c_string(&spec) {
        // SAFETY: on the main thread, with a string that outlives the call.
        Ok(json) => run_on_main(move || unsafe { flow_notifications_post_update(json.as_ptr()) }),
        Err(error) => tracing::warn!(%error, "Failed to post an update notification"),
    }
}

/// Posts a simple local notification through Flow's own delegate.
#[cfg(target_os = "ios")]
pub(crate) fn post_simple(title: &str, body: &str) {
    let (Ok(t), Ok(b)) = (CString::new(title.replace('\0', "")), CString::new(body.replace('\0', ""))) else { return; };
    run_on_main(move || unsafe { flow_notifications_post_simple(t.as_ptr(), b.as_ptr()) });
}

#[cfg(target_os = "ios")]
async fn thumbnail(client: &reqwest::Client, entry: &PendingNotification) -> Option<PathBuf> {
    // Movies & TV notifications carry a title id, which has no YouTube thumbnail.
    let url = if crate::titles::id::is_title_id(&entry.video_id) {
        entry.thumbnail_url.clone()?
    } else {
        format!("https://i.ytimg.com/vi/{}/mqdefault.jpg", entry.video_id)
    };
    let response = client.get(url).timeout(THUMBNAIL_TIMEOUT).send().await.ok()?;
    let bytes = response.error_for_status().ok()?.bytes().await.ok()?;
    let name = entry.video_id.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-', "_");
    let path = std::env::temp_dir().join(format!("flow-upload-{name}.jpg"));
    tokio::fs::write(&path, &bytes).await.ok()?;
    Some(path)
}

/// Shows these as system notifications, one group per channel.
#[cfg(target_os = "ios")]
pub(crate) async fn post(client: &reqwest::Client, pending: &[PendingNotification]) {
    let pictures = futures_util::future::join_all(pending.iter().map(|entry| thumbnail(client, entry))).await;
    for (entry, picture) in pending.iter().zip(pictures) {
        let spec = build_upload_payload(
            &entry.video_id,
            &entry.title,
            &entry.channel_name,
            entry.channel_id.as_deref(),
            entry.thumbnail_url.as_deref(),
            entry.published_text.as_deref(),
            crate::titles::id::is_title_id(&entry.video_id),
            picture.as_deref().and_then(|path| path.to_str()),
        );
        match to_c_string(&spec) {
            // SAFETY: on the main thread, with a string that outlives the call.
            Ok(json) => run_on_main(move || unsafe { flow_notifications_post(json.as_ptr()) }),
            Err(error) => tracing::warn!(%error, "Failed to post a notification"),
        }
    }
}

fn build_upload_payload(
    video_id: &str,
    video_title: &str,
    channel_name: &str,
    channel_id: Option<&str>,
    thumbnail_url: Option<&str>,
    published_text: Option<&str>,
    is_title: bool,
    image_path: Option<&str>,
) -> Value {
    json!({
        "videoId": video_id,
        "title": channel_name,
        "body": video_title,
        "videoTitle": video_title,
        "channelName": channel_name,
        "channelId": channel_id.unwrap_or_default(),
        "thumbnailUrl": thumbnail_url.unwrap_or_default(),
        "publishedText": published_text.unwrap_or_default(),
        "isTitle": is_title,
        "thread": channel_id.unwrap_or(channel_name),
        "image": image_path.unwrap_or_default(),
    })
}

struct ThrottleEntry {
    status: String,
    last_live: Instant,
    last_live_pct: Option<u8>,
    last_fallback: Instant,
    last_fallback_pct: Option<u8>,
}

static DOWNLOAD_THROTTLE: OnceLock<Mutex<HashMap<String, ThrottleEntry>>> = OnceLock::new();

#[derive(Debug, Clone)]
pub(crate) struct DownloadNoticeInput<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub subtitle: &'a str,
    pub status: &'a str,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub bytes_per_second: Option<u64>,
    pub active_count: usize,
}

fn short_bytes(b: u64) -> String {
    if b >= 1_073_741_824 { format!("{:.1} GB", b as f64 / 1_073_741_824.0) }
    else if b >= 1_048_576 { format!("{:.1} MB", b as f64 / 1_048_576.0) }
    else if b >= 1024 { format!("{} KB", b / 1024) }
    else { format!("{b} B") }
}

fn status_label(status: &str, de: bool) -> &'static str {
    match (status, de) {
        ("queued", true) => "In Warteschlange", ("queued", false) => "Queued",
        ("paused", true) => "Pausiert", ("paused", false) => "Paused",
        ("waitingForNetwork", true) => "Wartet auf Netzwerk", ("waitingForNetwork", false) => "Waiting for network",
        ("muxing", true) => "Wird fertiggestellt…", ("muxing", false) => "Finishing…",
        ("completed", true) => "Download abgeschlossen", ("completed", false) => "Download complete",
        ("failed", true) => "Download fehlgeschlagen", ("failed", false) => "Download failed",
        ("cancelled", true) => "Download abgebrochen", ("cancelled", false) => "Download cancelled",
        (_, true) => "Wird heruntergeladen", (_, false) => "Downloading",
    }
}

fn build_download_payload(input: &DownloadNoticeInput<'_>, de: bool, fallback_allowed: bool) -> Value {
    let terminal = matches!(input.status, "completed" | "failed" | "cancelled");
    let fraction = input.total_bytes.filter(|t| *t > 0).map_or(-1.0, |t| (input.downloaded_bytes as f64 / t as f64).clamp(0.0, 1.0));
    let percent: i64 = if fraction >= 0.0 { (fraction * 100.0).round() as i64 } else { -1 };
    let label = status_label(input.status, de);
    let detail = if input.status == "downloading" {
        let mut parts = Vec::new();
        if percent >= 0 { parts.push(format!("{percent}%")); }
        if let Some(t) = input.total_bytes.filter(|t| *t > 0) { parts.push(format!("{} / {}", short_bytes(input.downloaded_bytes), short_bytes(t))); }
        else if input.downloaded_bytes > 0 { parts.push(short_bytes(input.downloaded_bytes)); }
        if let Some(bps) = input.bytes_per_second.filter(|b| *b > 0) { parts.push(format!("{}/s", short_bytes(bps))); }
        if parts.is_empty() { label.to_string() } else { parts.join(" · ") }
    } else { label.to_string() };
    json!({
        "id": input.id, "title": input.title, "subtitle": input.subtitle, "status": input.status,
        "fraction": fraction, "percent": percent, "detail": detail,
        "activeCount": input.active_count.max(1), "terminal": terminal,
        "fallbackAllowed": fallback_allowed, "notifyTitle": label, "notifyBody": input.title,
    })
}

fn decide_throttle(entries: &mut HashMap<String, ThrottleEntry>, id: &str, status: &str, pct: Option<u8>, now: Instant) -> Option<bool> {
    if matches!(status, "completed" | "failed" | "cancelled") { entries.remove(id); return Some(true); }
    let Some(prev) = entries.get_mut(id) else {
        entries.insert(id.to_string(), ThrottleEntry { status: status.to_string(), last_live: now, last_live_pct: pct, last_fallback: now, last_fallback_pct: pct });
        return Some(true);
    };
    if prev.status != status {
        *prev = ThrottleEntry { status: status.to_string(), last_live: now, last_live_pct: pct, last_fallback: now, last_fallback_pct: pct };
        return Some(true);
    }
    let live_due = match (pct, prev.last_live_pct) {
        (Some(p), Some(old)) => now.duration_since(prev.last_live) >= LIVE_MIN_INTERVAL && p.abs_diff(old) >= 2,
        (Some(_), None) => true,
        _ => now.duration_since(prev.last_live) >= LIVE_UNKNOWN_INTERVAL,
    };
    if !live_due { return None; }
    prev.last_live = now;
    prev.last_live_pct = pct;
    let fallback_due = match (pct, prev.last_fallback_pct) {
        (Some(p), Some(old)) => now.duration_since(prev.last_fallback) >= FALLBACK_MIN_INTERVAL && p.abs_diff(old) >= 5,
        _ => now.duration_since(prev.last_fallback) >= FALLBACK_MIN_INTERVAL,
    };
    if fallback_due { prev.last_fallback = now; prev.last_fallback_pct = pct; }
    Some(fallback_due)
}

#[cfg(target_os = "ios")]
pub(crate) fn update_download_progress(input: &DownloadNoticeInput<'_>) {
    if !DOWNLOAD_NOTIFS_ENABLED.load(Ordering::Acquire) { return; }
    let pct = input.total_bytes.filter(|t| *t > 0).map(|t| ((input.downloaded_bytes as f64 / t as f64).clamp(0.0, 1.0) * 100.0).round() as u8);
    let fallback_allowed = {
        let Ok(mut entries) = DOWNLOAD_THROTTLE.get_or_init(|| Mutex::new(HashMap::new())).lock() else { return; };
        match decide_throttle(&mut entries, input.id, input.status, pct, Instant::now()) {
            Some(v) => v,
            None => return,
        }
    };
    let payload = build_download_payload(input, DOWNLOAD_NOTIFS_GERMAN.load(Ordering::Acquire), fallback_allowed);
    if let Ok(json) = to_c_string(&payload) { run_on_main(move || unsafe { flow_notifications_update_download(json.as_ptr()) }); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_download_progress_payload_en_and_de() {
        let input = DownloadNoticeInput {
            id: "dl-1", title: "Linux Review", subtitle: "1080p", status: "downloading",
            downloaded_bytes: 50 * 1_048_576, total_bytes: Some(100 * 1_048_576),
            bytes_per_second: Some(5 * 1_048_576), active_count: 2,
        };
        let en = build_download_payload(&input, false, true);
        assert_eq!(en["percent"], 50);
        assert_eq!(en["detail"], "50% · 50.0 MB / 100.0 MB · 5.0 MB/s");
        let de = build_download_payload(&DownloadNoticeInput { status: "completed", ..input }, true, true);
        assert_eq!(de["terminal"], true);
        assert_eq!(de["notifyTitle"], "Download abgeschlossen");
    }

    #[test]
    fn throttles_updates_and_flushes_on_status_change() {
        let mut entries = HashMap::new();
        let t0 = Instant::now();
        assert_eq!(decide_throttle(&mut entries, "a", "downloading", Some(10), t0), Some(true));
        assert_eq!(decide_throttle(&mut entries, "a", "downloading", Some(11), t0 + Duration::from_millis(500)), None);
        assert_eq!(decide_throttle(&mut entries, "a", "downloading", Some(13), t0 + Duration::from_millis(1500)), Some(false));
        assert_eq!(decide_throttle(&mut entries, "a", "downloading", Some(20), t0 + Duration::from_secs(5)), Some(true));
        assert_eq!(decide_throttle(&mut entries, "a", "paused", Some(20), t0 + Duration::from_millis(5100)), Some(true));
        assert_eq!(decide_throttle(&mut entries, "a", "completed", Some(100), t0 + Duration::from_millis(5200)), Some(true));
        assert!(!entries.contains_key("a"));
    }

    #[test]
    fn builds_upload_payload_with_playlist_action_metadata() {
        let payload = build_upload_payload(
            "dQw4w9WgXcQ",
            "New Video",
            "Demo Channel",
            Some("UC123"),
            Some("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"),
            Some("1 hour ago"),
            false,
            Some("/tmp/thumb.jpg"),
        );
        assert_eq!(payload["videoId"], "dQw4w9WgXcQ");
        assert_eq!(payload["videoTitle"], "New Video");
        assert_eq!(payload["channelName"], "Demo Channel");
        assert_eq!(payload["channelId"], "UC123");
        assert_eq!(payload["isTitle"], false);
        assert_eq!(payload["image"], "/tmp/thumb.jpg");
    }
}

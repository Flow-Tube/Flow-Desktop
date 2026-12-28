//! Notifications on iOS: new uploads with their thumbnail, the permission for them, and the video a tap
//! opens. The system calls are in `ios/FlowNotifications.m`, which `build.rs` compiles for iOS.

use std::ffi::{CStr, c_char};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde_json::json;
use tauri::{AppHandle, Emitter};

use crate::ios_chrome::run_on_main;
use crate::ios_glass::player::to_c_string;
use crate::services::notification_service::{ACTIVATE_NOTIFICATION_EVENT, PendingNotification};

/// A slow picture must not hold back the notification, least of all in the background.
const THUMBNAIL_TIMEOUT: Duration = Duration::from_secs(5);

/// Emitted when the user taps a local "new version available" notification.
pub const UPDATE_NOTIFICATION_TAPPED_EVENT: &str = "notifications://update";

unsafe extern "C" {
    fn flow_notifications_start(tapped: extern "C" fn(*const c_char));
    fn flow_notifications_set_update_tap(tapped: extern "C" fn(*const c_char));
    fn flow_notifications_ask();
    fn flow_notifications_post(json: *const c_char);
    fn flow_notifications_post_update(json: *const c_char);
}

static APP: OnceLock<AppHandle> = OnceLock::new();
/// The video of the last tap until the page takes it, which can be long after when the tap starts the app.
static TAPPED: Mutex<Option<String>> = Mutex::new(None);
/// The release tag of the last update notification tap until the page takes it.
static TAPPED_UPDATE: Mutex<Option<String>> = Mutex::new(None);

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

/// Called from the app's setup, which runs while iOS launches it.
pub(crate) fn start(app: &AppHandle) {
    let _ = APP.set(app.clone());
    // SAFETY: on the main thread, with functions that live as long as the program.
    run_on_main(|| unsafe {
        flow_notifications_start(tapped);
        flow_notifications_set_update_tap(update_tapped);
    });
}

/// Asks for the permission when the app is on screen and iOS has not asked before.
pub(crate) fn ask_permission() {
    // SAFETY: on the main thread.
    run_on_main(|| unsafe { flow_notifications_ask() });
}

/// The video of the notification that was tapped, once.
#[tauri::command]
pub fn ios_take_notification_tap() -> Option<String> {
    TAPPED.lock().ok().and_then(|mut held| held.take())
}

/// The release tag of the update notification that was tapped, once.
#[tauri::command]
pub fn ios_take_update_notification_tap() -> Option<String> {
    TAPPED_UPDATE.lock().ok().and_then(|mut held| held.take())
}

/// Posts a local notification announcing a new app version.
pub(crate) fn post_update(tag: &str, title: &str, body: &str) {
    let spec = json!({ "tag": tag, "title": title, "body": body });
    match to_c_string(&spec) {
        // SAFETY: on the main thread, with a string that outlives the call.
        Ok(json) => run_on_main(move || unsafe { flow_notifications_post_update(json.as_ptr()) }),
        Err(error) => tracing::warn!(%error, "Failed to post an update notification"),
    }
}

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
pub(crate) async fn post(client: &reqwest::Client, pending: &[PendingNotification]) {
    let pictures = futures_util::future::join_all(pending.iter().map(|entry| thumbnail(client, entry))).await;
    for (entry, picture) in pending.iter().zip(pictures) {
        let spec = json!({
            "videoId": entry.video_id,
            "title": entry.channel_name,
            "body": entry.title,
            "thread": entry.channel_id.as_deref().unwrap_or(&entry.channel_name),
            "image": picture.map(|path| path.to_string_lossy().into_owned()).unwrap_or_default(),
        });
        match to_c_string(&spec) {
            // SAFETY: on the main thread, with a string that outlives the call.
            Ok(json) => run_on_main(move || unsafe { flow_notifications_post(json.as_ptr()) }),
            Err(error) => tracing::warn!(%error, "Failed to post a notification"),
        }
    }
}

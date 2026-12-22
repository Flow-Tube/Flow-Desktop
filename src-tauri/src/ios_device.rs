//! What Settings needs from the device: its video decoders, the kind of connection, the app lock,
//! touch feedback and the bedtime reminder. The system calls are in `ios/FlowDevice.m`, which
//! `build.rs` compiles for iOS.

use std::ffi::{CStr, CString, c_char, c_int};
use std::sync::Mutex;
use std::time::Duration;

use objc2::runtime::Bool;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};
use tokio::sync::oneshot;

use crate::ios_chrome::{on_main_thread, share_file_on_ios};
use crate::ios_glass::MAIN_THREAD_TIMEOUT;
use crate::ios_glass::player::{remember, to_c_string};

/// Face ID, a wrong try and the passcode after it can take a while.
const AUTHENTICATION_TIMEOUT: Duration = Duration::from_secs(120);

unsafe extern "C" {
    fn flow_device_codecs() -> c_int;
    fn flow_device_watch_network();
    fn flow_device_network() -> c_int;
    fn flow_device_info() -> *mut c_char;
    fn flow_privacy_start();
    fn flow_privacy_configure(json: *const c_char);
    fn flow_privacy_authenticate(reason: *const c_char, done: extern "C" fn(c_int));
    fn flow_device_haptic(kind: c_int);
    fn flow_device_set_haptics(enabled: Bool);
    fn flow_device_open_notification_settings();
    fn flow_reminder_bedtime(json: *const c_char);
    fn flow_device_app_icon() -> *mut c_char;
    fn flow_device_set_app_icon(name: *const c_char, done: extern "C" fn(c_int));
    fn free(pointer: *mut std::ffi::c_void);
}

/// Registers the VP9 decoder, watches the network and puts the app lock up. Called once, as the app
/// starts, so a locked app never shows its content first.
pub(crate) fn start(app: &AppHandle) {
    remember(app);
    let _ = app.run_on_main_thread(|| {
        // SAFETY: on the main thread, as all three ask for.
        unsafe {
            flow_privacy_start();
            flow_device_watch_network();
        }
    });
    // SAFETY: may be called from any thread; it settles its answer once.
    std::thread::spawn(|| unsafe { flow_device_codecs() });
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct VideoCodecs {
    h264: bool,
    vp9: bool,
    av1: bool,
}

/// The codecs `AVPlayer` decodes in hardware on this device.
#[tauri::command]
pub async fn native_supported_video_codecs() -> VideoCodecs {
    // SAFETY: as above.
    let codecs = unsafe { flow_device_codecs() };
    VideoCodecs {
        h264: codecs & 1 != 0,
        vp9: codecs & 2 != 0,
        av1: codecs & 4 != 0,
    }
}

/// 0 no connection, 1 Wi-Fi or cable, 2 mobile data. Changes arrive as "network" events.
#[tauri::command]
pub async fn ios_network_kind(app: AppHandle) -> Result<i32, String> {
    // SAFETY: on the main thread.
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, || unsafe { flow_device_network() })
}

/// The model identifier and the system version.
#[tauri::command]
pub async fn ios_device_info(app: AppHandle) -> Result<Value, String> {
    let json = on_main_thread(&app, MAIN_THREAD_TIMEOUT, || {
        // SAFETY: on the main thread; the string is ours to free and is copied before that.
        unsafe {
            let raw = flow_device_info();
            if raw.is_null() {
                return String::from("{}");
            }
            let text = CStr::from_ptr(raw).to_string_lossy().into_owned();
            free(raw.cast());
            text
        }
    })?;
    serde_json::from_str(&json).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn ios_privacy_configure(app: AppHandle, spec: Value) -> Result<(), String> {
    let json = to_c_string(&spec)?;
    // SAFETY: on the main thread, with a string that outlives the call.
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        flow_privacy_configure(json.as_ptr());
    })
}

static AUTHENTICATING: Mutex<Option<oneshot::Sender<c_int>>> = Mutex::new(None);

extern "C" fn authenticated(result: c_int) {
    if let Some(sender) = AUTHENTICATING.lock().ok().and_then(|mut held| held.take()) {
        let _ = sender.send(result);
    }
}

/// Asks for Face ID, Touch ID or the passcode: "owner", "refused", "unavailable" without a passcode, or
/// "failed" when iOS could not ask.
#[tauri::command]
pub async fn ios_privacy_authenticate(app: AppHandle, reason: String) -> Result<&'static str, String> {
    let reason = CString::new(reason).map_err(|error| error.to_string())?;
    let (sender, receiver) = oneshot::channel();
    if let Ok(mut held) = AUTHENTICATING.lock() {
        *held = Some(sender);
    }
    app.run_on_main_thread(move || {
        // SAFETY: on the main thread; the text is copied during the call.
        unsafe { flow_privacy_authenticate(reason.as_ptr(), authenticated) }
    })
    .map_err(|error| error.to_string())?;
    let result = tokio::time::timeout(AUTHENTICATION_TIMEOUT, receiver)
        .await
        .map_err(|_| "iOS did not answer in time".to_string())?
        .map_err(|_| "another request took over".to_string())?;
    Ok(match result {
        1 => "owner",
        0 => "refused",
        -1 => "unavailable",
        _ => "failed",
    })
}

/// Whether taps are felt, on the page and on the native controls.
#[tauri::command]
pub fn ios_set_haptics(app: AppHandle, enabled: bool) {
    // SAFETY: on the main thread.
    let _ = app.run_on_main_thread(move || unsafe { flow_device_set_haptics(Bool::new(enabled)) });
}

/// 0 selection, 1 light.
#[tauri::command]
pub fn ios_haptic(app: AppHandle, kind: i32) {
    // SAFETY: on the main thread.
    let _ = app.run_on_main_thread(move || unsafe { flow_device_haptic(kind) });
}

#[tauri::command]
pub fn ios_open_notification_settings(app: AppHandle) {
    // SAFETY: on the main thread.
    let _ = app.run_on_main_thread(|| unsafe { flow_device_open_notification_settings() });
}

/// Schedules the daily bedtime reminder, or takes it back without a spec.
#[tauri::command]
pub async fn ios_schedule_bedtime(app: AppHandle, spec: Option<Value>) -> Result<(), String> {
    let json = spec.as_ref().map(to_c_string).transpose()?;
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || {
        let pointer = json.as_ref().map_or(std::ptr::null(), |json| json.as_ptr());
        // SAFETY: on the main thread, with a string that outlives the call or null.
        unsafe { flow_reminder_bedtime(pointer) }
    })
}

/// Offers `text` as a file in the system's share sheet.
#[tauri::command]
pub async fn ios_share_text(app: AppHandle, name: String, text: String) -> Result<(), String> {
    let file_name = std::path::Path::new(&name)
        .file_name()
        .ok_or("the file needs a name")?
        .to_owned();
    let folder = app.path().temp_dir().map_err(|error| error.to_string())?;
    let path = folder.join(file_name);
    tokio::fs::write(&path, text).await.map_err(|error| error.to_string())?;
    share_file_on_ios(&app, &path)
}

static SETTING_ICON: Mutex<Option<oneshot::Sender<c_int>>> = Mutex::new(None);

extern "C" fn app_icon_applied(result: c_int) {
    if let Some(sender) = SETTING_ICON.lock().ok().and_then(|mut held| held.take()) {
        let _ = sender.send(result);
    }
}

/// The active alternate icon name, or `"default"` when using the primary AppIcon.
#[tauri::command]
pub async fn ios_get_app_icon(app: AppHandle) -> Result<String, String> {
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, || {
        // SAFETY: on the main thread; the string is ours to free and is copied before that.
        unsafe {
            let raw = flow_device_app_icon();
            if raw.is_null() {
                return String::from("default");
            }
            let text = CStr::from_ptr(raw).to_string_lossy().into_owned();
            free(raw.cast());
            text
        }
    })
}

/// Switches the iOS home-screen icon: `"ok"`, `"unsupported"`, or `"failed"`.
#[tauri::command]
pub async fn ios_set_app_icon(app: AppHandle, icon: String) -> Result<&'static str, String> {
    let name = CString::new(icon).map_err(|error| error.to_string())?;
    let (sender, receiver) = oneshot::channel();
    if let Ok(mut held) = SETTING_ICON.lock() {
        *held = Some(sender);
    }
    app.run_on_main_thread(move || {
        // SAFETY: on the main thread; the text is copied during the call.
        unsafe { flow_device_set_app_icon(name.as_ptr(), app_icon_applied) }
    })
    .map_err(|error| error.to_string())?;
    let result = tokio::time::timeout(Duration::from_secs(60), receiver)
        .await
        .map_err(|_| "iOS did not answer in time".to_string())?
        .map_err(|_| "another request took over".to_string())?;
    Ok(match result {
        1 => "ok",
        -1 => "unsupported",
        _ => "failed",
    })
}

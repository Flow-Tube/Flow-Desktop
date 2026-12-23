//! The QR scanner of the Sync pages on iOS. A web view's `getUserMedia` isn't reliably there on Tauri's
//! `tauri://localhost`, so the camera is a native full-screen page: `ios/FlowCamera.m`, which `build.rs`
//! compiles for iOS.

use std::ffi::{CStr, CString, c_char, c_int};
use std::sync::Mutex;

use tokio::sync::oneshot;

use crate::ios_chrome::run_on_main;

type Scanned = Result<Option<String>, String>;

unsafe extern "C" {
    fn flow_camera_scan(
        hint: *const c_char,
        close_label: *const c_char,
        done: extern "C" fn(c_int, *const c_char),
    );
    fn flow_camera_open_settings();
}

/// Who waits for the scan on screen.
static SCANNING: Mutex<Option<oneshot::Sender<Scanned>>> = Mutex::new(None);

/// What the page is told about a scan: the text, none when it was closed, or why there was no scan.
fn outcome(result: c_int, text: Option<String>) -> Scanned {
    match (result, text) {
        (1, Some(text)) => Ok(Some(text)),
        (0, _) => Ok(None),
        (-1, _) => Err("denied".to_string()),
        (-2, _) => Err("unavailable".to_string()),
        _ => Err("failed".to_string()),
    }
}

extern "C" fn scanned(result: c_int, text: *const c_char) {
    let text = (!text.is_null()).then(|| {
        // SAFETY: the native side passes a NUL-terminated string that lives through this call.
        unsafe { CStr::from_ptr(text) }.to_string_lossy().into_owned()
    });
    if let Some(sender) = SCANNING.lock().ok().and_then(|mut waiting| waiting.take()) {
        let _ = sender.send(outcome(result, text));
    }
}

/// Scans a QR code: its text, or none when the person closed the scanner. Fails with "denied",
/// "unavailable" (no camera), "busy" or "failed".
#[tauri::command]
pub async fn ios_scan_qr_code(hint: String, close_label: String) -> Scanned {
    let hint = CString::new(hint).map_err(|error| error.to_string())?;
    let close_label = CString::new(close_label).map_err(|error| error.to_string())?;
    let (sender, receiver) = oneshot::channel();
    {
        let mut waiting = SCANNING.lock().map_err(|error| error.to_string())?;
        if waiting.is_some() {
            return Err("busy".to_string());
        }
        *waiting = Some(sender);
    }
    run_on_main(move || {
        // SAFETY: on the main thread, with strings the native side copies.
        unsafe { flow_camera_scan(hint.as_ptr(), close_label.as_ptr(), scanned) };
    });
    receiver.await.unwrap_or(Ok(None))
}

/// Opens Flow's page in the system settings, where the camera can be allowed again.
#[tauri::command]
pub fn ios_open_app_settings() {
    // SAFETY: on the main thread.
    run_on_main(|| unsafe { flow_camera_open_settings() });
}

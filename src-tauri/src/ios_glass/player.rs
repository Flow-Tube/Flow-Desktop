//! The full music player's Liquid Glass controls, menu and bottom sheets. UIKit draws them from the
//! specs the page sends (`src/lib/nativePlayerGlass.ts`); the drawing is in `ios/FlowPlayerGlass.m`,
//! which `build.rs` compiles for iOS.

use std::ffi::{CStr, CString, c_char};
use std::sync::OnceLock;

use objc2::runtime::AnyObject;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::ios_chrome::{on_main_thread, root_view_controller};
use crate::ios_glass::{MAIN_THREAD_TIMEOUT, parse_hex_rgb};

const PLAYER_EVENT: &str = "ios-glass-player";

unsafe extern "C" {
    fn flow_player_glass_set_emit(emit: extern "C" fn(*const c_char));
    fn flow_player_glass_apply_islands(root: *mut AnyObject, json: *const c_char);
    fn flow_player_glass_apply_sheet(root: *mut AnyObject, json: *const c_char);
    fn flow_player_glass_dismiss_sheet();
    fn flow_brand_logo(red: f64, green: f64, blue: f64, height: f64) -> *mut AnyObject;
}

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" fn emit(json: *const c_char) {
    if json.is_null() {
        return;
    }
    // SAFETY: the native side passes a NUL-terminated string that lives through this call.
    let text = unsafe { CStr::from_ptr(json) };
    if let (Some(app), Ok(payload)) = (APP.get(), serde_json::from_slice::<Value>(text.to_bytes())) {
        let _ = app.emit(PLAYER_EVENT, payload);
    }
}

pub(crate) fn remember(app: &AppHandle) {
    if APP.set(app.clone()).is_ok() {
        // SAFETY: stores a function pointer that lives as long as the program.
        unsafe { flow_player_glass_set_emit(emit) };
    }
}

pub(crate) fn to_c_string(spec: &Value) -> Result<CString, String> {
    CString::new(spec.to_string()).map_err(|error| error.to_string())
}

/// Shows, moves or hides the player's floating glass controls.
#[tauri::command]
pub async fn ios_glass_set_player_islands(app: AppHandle, spec: Value) -> Result<(), String> {
    remember(&app);
    let json = to_c_string(&spec)?;
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || {
        // SAFETY: on the main thread, with the window's root view controller or null.
        unsafe { flow_player_glass_apply_islands(root_view_controller(), json.as_ptr()) };
    })
}

/// Presents or updates the bottom sheet; without a spec, closes it.
#[tauri::command]
pub async fn ios_glass_set_player_sheet(app: AppHandle, spec: Option<Value>) -> Result<(), String> {
    remember(&app);
    let json = spec.as_ref().map(to_c_string).transpose()?;
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || {
        // SAFETY: as above.
        unsafe {
            match &json {
                Some(json) => flow_player_glass_apply_sheet(root_view_controller(), json.as_ptr()),
                None => flow_player_glass_dismiss_sheet(),
            }
        }
    })
}

/// Flow's badge in the theme's accent, or in the brand's red without one. Main thread only.
pub(crate) unsafe fn brand_logo(accent_hex: Option<&str>, height: f64) -> *mut AnyObject {
    let (red, green, blue) = accent_hex.and_then(parse_hex_rgb).unwrap_or((1.0, 0.0, 0.0));
    unsafe { flow_brand_logo(red, green, blue, height) }
}

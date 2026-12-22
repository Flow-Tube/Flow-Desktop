//! The app's menus and list sheets in Liquid Glass, outside the music player. UIKit draws them from
//! the specs the page sends (`src/lib/nativeMenus.ts`, `src/lib/nativeListSheet.ts`); the drawing is
//! in `ios/FlowMenusGlass.m`, which `build.rs` compiles for iOS.

use std::ffi::c_char;

use objc2::runtime::{AnyObject, Bool};
use serde_json::Value;
use tauri::AppHandle;

use crate::ios_chrome::{on_main_thread, root_view_controller};
use crate::ios_glass::MAIN_THREAD_TIMEOUT;
use crate::ios_glass::player::{remember, to_c_string};

unsafe extern "C" {
    fn flow_menus_show(root: *mut AnyObject, json: *const c_char) -> Bool;
    fn flow_list_sheet_apply(root: *mut AnyObject, json: *const c_char);
    fn flow_list_sheet_dismiss();
}

/// Opens a system menu. False when this iOS can't, so the page shows its own.
#[tauri::command]
pub async fn ios_glass_show_menu(app: AppHandle, spec: Value) -> Result<bool, String> {
    remember(&app);
    let json = to_c_string(&spec)?;
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || {
        // SAFETY: on the main thread, with the window's root view controller or null.
        unsafe { flow_menus_show(root_view_controller(), json.as_ptr()) }.as_bool()
    })
}

/// Presents or updates the list sheet; without a spec, closes it.
#[tauri::command]
pub async fn ios_glass_set_list_sheet(app: AppHandle, spec: Option<Value>) -> Result<(), String> {
    remember(&app);
    let json = spec.as_ref().map(to_c_string).transpose()?;
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || {
        // SAFETY: as above.
        unsafe {
            match &json {
                Some(json) => flow_list_sheet_apply(root_view_controller(), json.as_ptr()),
                None => flow_list_sheet_dismiss(),
            }
        }
    })
}

/// A haptic tap on macOS Force Touch trackpads; nothing elsewhere. Synchronous on purpose: Tauri
/// runs synchronous commands on the main thread, where `AppKit` must be used.
#[tauri::command]
pub fn haptic_tick() {
    #[cfg(target_os = "macos")]
    crate::macos_trackpad::haptic_tick();
}

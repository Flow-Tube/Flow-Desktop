//! Settings > Appearance > Window buttons, kept in a small device file as well as in the settings
//! table, because the main window is built from the config before the database opens. With the
//! system title bar (#931) the window has to be decorated from its first frame.

use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime, State};

use crate::commands::app_window::APP_WINDOW_PREFIX;
use crate::errors::{AppError, ErrorResponse};

const FILE: &str = "window_buttons.json";

/// Where the window buttons go. The values match `window_buttons` in `src/lib/settings/schema.ts`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WindowButtons {
    #[default]
    Titlebar,
    Topbar,
    None,
    System,
}

impl WindowButtons {
    #[must_use]
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "titlebar" => Some(Self::Titlebar),
            "topbar" => Some(Self::Topbar),
            "none" => Some(Self::None),
            "system" => Some(Self::System),
            _ => None,
        }
    }

    /// Whether the window carries the system's own frame. macOS always does.
    #[must_use]
    pub fn system_frame(self) -> bool {
        cfg!(target_os = "macos") || self == Self::System
    }
}

#[derive(Default, Serialize, Deserialize)]
struct Stored {
    buttons: WindowButtons,
}

/// The saved choice, or the default when there is none or it can't be read.
#[must_use]
pub fn read(dir: &Path) -> WindowButtons {
    std::fs::read_to_string(dir.join(FILE))
        .ok()
        .and_then(|raw| serde_json::from_str::<Stored>(&raw).ok())
        .unwrap_or_default()
        .buttons
}

fn write(dir: &Path, buttons: WindowButtons) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let raw = serde_json::to_string(&Stored { buttons }).map_err(std::io::Error::other)?;
    std::fs::write(dir.join(FILE), raw)
}

/// Gives the main window, and so every window copied from its config, the saved frame.
pub fn apply_to_config(config: &mut tauri::Config, buttons: WindowButtons) {
    for window in config.app.windows.iter_mut().filter(|w| w.label == "main") {
        window.decorations = buttons.system_frame();
    }
}

/// The choice in effect, for windows opened later.
pub struct WindowChrome(Mutex<WindowButtons>);

impl WindowChrome {
    #[must_use]
    pub fn new(buttons: WindowButtons) -> Self {
        Self(Mutex::new(buttons))
    }

    #[must_use]
    pub fn current(&self) -> WindowButtons {
        self.0
            .lock()
            .map_or_else(|poisoned| *poisoned.into_inner(), |buttons| *buttons)
    }
}

fn is_app_window(label: &str) -> bool {
    label == "main" || label.starts_with(APP_WINDOW_PREFIX)
}

/// Saves the choice for the next launch and gives every Flow window its frame now. The pop-out
/// player keeps its own.
#[tauri::command]
pub fn set_window_buttons<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, WindowChrome>,
    place: &str,
) -> Result<(), ErrorResponse> {
    let buttons = WindowButtons::parse(place).ok_or_else(|| {
        ErrorResponse::from(AppError::Internal(format!(
            "Unknown window buttons place: {place}"
        )))
    })?;
    let changed = {
        let mut current = state.0.lock().map_err(|error| {
            ErrorResponse::from(AppError::Internal(format!(
                "Window buttons lock failed: {error}"
            )))
        })?;
        let changed = *current != buttons;
        *current = buttons;
        changed
    };
    if let Some(dir) = crate::profiles::app_data_dir(&app.config().identifier) {
        if read(&dir) != buttons {
            write(&dir, buttons).map_err(|error| {
                ErrorResponse::from(AppError::Internal(format!(
                    "Could not save the window buttons: {error}"
                )))
            })?;
        }
    }
    if changed {
        for (label, window) in app.webview_windows() {
            if !is_app_window(&label) {
                continue;
            }
            if let Err(error) = window.set_decorations(buttons.system_frame()) {
                tracing::warn!(%error, %label, "Could not change the window frame");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_it_wrote_and_defaults_otherwise() {
        let dir = std::env::temp_dir().join(format!("flow-window-buttons-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(read(&dir), WindowButtons::Titlebar);
        write(&dir, WindowButtons::System).unwrap();
        assert_eq!(read(&dir), WindowButtons::System);
        std::fs::write(dir.join(FILE), "not json").unwrap();
        assert_eq!(read(&dir), WindowButtons::Titlebar);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn parses_the_schema_values_only() {
        for value in ["titlebar", "topbar", "none", "system"] {
            assert!(WindowButtons::parse(value).is_some(), "{value}");
        }
        assert_eq!(WindowButtons::parse("native"), None);
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn only_the_system_choice_decorates_the_main_window() {
        let mut config = tauri::Config::default();
        config.app.windows = vec![tauri::utils::config::WindowConfig {
            label: "main".into(),
            decorations: false,
            ..Default::default()
        }];
        apply_to_config(&mut config, WindowButtons::Topbar);
        assert!(!config.app.windows[0].decorations);
        apply_to_config(&mut config, WindowButtons::System);
        assert!(config.app.windows[0].decorations);
    }

    #[test]
    fn app_windows_are_main_and_the_extra_windows() {
        assert!(is_app_window("main"));
        assert!(is_app_window(&format!("{APP_WINDOW_PREFIX}2")));
        assert!(!is_app_window("pip"));
    }
}

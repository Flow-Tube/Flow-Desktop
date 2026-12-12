//! Settings > Appearance > Window buttons, kept in a small device file as well as in the settings
//! table, because the main window is built from the config before the database opens. With the
//! system title bar (#931) the window has to be decorated from its first frame. On macOS, "in the
//! top bar" builds the windows with the traffic lights over Flow's top bar; Tauri places them only
//! when a window is built, so that choice applies on the next launch.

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

/// Where the close button sits with the traffic lights over the top bar: 18 points in, and low
/// enough that the three buttons are centred in the 56-point bar (`h-14` in `Topbar.tsx`). Tao
/// grows the title bar to the button height plus `y`, and `AppKit` keeps the buttons 2 points above
/// its middle, so their centre lands at `y - 2`.
pub const TRAFFIC_LIGHTS: (f64, f64) = (18.0, 30.0);

/// Gives the main window, and so every window copied from its config, the saved frame.
pub fn apply_to_config(config: &mut tauri::Config, buttons: WindowButtons) {
    for window in config.app.windows.iter_mut().filter(|w| w.label == "main") {
        window.decorations = buttons.system_frame();
        if cfg!(target_os = "macos") && buttons == WindowButtons::Topbar {
            window.title_bar_style = tauri::TitleBarStyle::Overlay;
            window.hidden_title = true;
            window.traffic_light_position = Some(tauri::utils::config::LogicalPosition {
                x: TRAFFIC_LIGHTS.0,
                y: TRAFFIC_LIGHTS.1,
            });
        }
    }
}

/// The choice in effect, for windows opened later, and the one the windows were built with.
pub struct WindowChrome {
    current: Mutex<WindowButtons>,
    launched: WindowButtons,
}

impl WindowChrome {
    #[must_use]
    pub fn new(buttons: WindowButtons) -> Self {
        Self {
            current: Mutex::new(buttons),
            launched: buttons,
        }
    }

    #[must_use]
    pub fn current(&self) -> WindowButtons {
        self.current
            .lock()
            .map_or_else(|poisoned| *poisoned.into_inner(), |buttons| *buttons)
    }
}

/// The choice this launch built its windows with. On macOS the page makes room for the traffic
/// lights only when they really sit over the top bar.
#[tauri::command]
pub fn window_buttons_at_launch(state: State<'_, WindowChrome>) -> WindowButtons {
    state.launched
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
        let mut current = state.current.lock().map_err(|error| {
            ErrorResponse::from(AppError::Internal(format!(
                "Window buttons lock failed: {error}"
            )))
        })?;
        let changed = *current != buttons;
        *current = buttons;
        changed
    };
    if let Some(dir) = crate::profiles::app_data_dir(&app.config().identifier)
        && read(&dir) != buttons
    {
        write(&dir, buttons).map_err(|error| {
            ErrorResponse::from(AppError::Internal(format!(
                "Could not save the window buttons: {error}"
            )))
        })?;
    }
    // macOS keeps its frame; its windows pick up the new place when Flow restarts.
    if changed && !cfg!(target_os = "macos") {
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

    #[cfg(target_os = "macos")]
    #[test]
    fn the_top_bar_choice_puts_the_traffic_lights_over_the_page_on_macos() {
        let main = || tauri::utils::config::WindowConfig {
            label: "main".into(),
            decorations: true,
            title_bar_style: tauri::TitleBarStyle::Transparent,
            ..Default::default()
        };
        let mut config = tauri::Config::default();
        config.app.windows = vec![main()];
        apply_to_config(&mut config, WindowButtons::Titlebar);
        assert_eq!(
            config.app.windows[0].title_bar_style,
            tauri::TitleBarStyle::Transparent
        );
        assert!(config.app.windows[0].traffic_light_position.is_none());

        config.app.windows = vec![main()];
        apply_to_config(&mut config, WindowButtons::Topbar);
        let window = &config.app.windows[0];
        assert_eq!(window.title_bar_style, tauri::TitleBarStyle::Overlay);
        assert!(window.hidden_title && window.decorations);
        assert!(window.traffic_light_position.is_some());
    }

    #[test]
    fn app_windows_are_main_and_the_extra_windows() {
        assert!(is_app_window("main"));
        assert!(is_app_window(&format!("{APP_WINDOW_PREFIX}2")));
        assert!(!is_app_window("pip"));
    }
}

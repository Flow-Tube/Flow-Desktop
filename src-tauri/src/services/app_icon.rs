//! The app icon picked in Settings > Appearance (#802): Flow for Android's launcher icons. While
//! the app runs it is the Dock or window icon; `launcher_icon` puts it on the Dock tile, the
//! shortcuts or the app menu entry for while Flow is closed. The installed app's own icon never
//! changes (rewriting a signed macOS bundle breaks its signature), so the default needs no file of
//! its own.
//!
//! The PNGs come from `scripts/app_icons.py`: on macOS the Dock icon, drawn on Apple's icon grid;
//! elsewhere the window icon, which Windows shows in the taskbar and Linux on X11.

use std::sync::{Mutex, PoisonError};

use tauri::image::Image;
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use super::launcher_icon::Picked;

pub const SETTING_KEY: &str = "app_icon";

#[cfg(target_os = "macos")]
macro_rules! png {
    ($id:literal, $suffix:literal) => {
        include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/icons/app-icons/dock/",
            $id,
            $suffix,
            ".png"
        ))
    };
}

#[cfg(not(target_os = "macos"))]
macro_rules! png {
    ($id:literal, $suffix:literal) => {
        include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/icons/app-icons/window/",
            $id,
            $suffix,
            ".png"
        ))
    };
}

struct AppIcon {
    id: &'static str,
    stable: &'static [u8],
    nightly: &'static [u8],
}

macro_rules! icons {
    ($($id:literal),* $(,)?) => {
        [$(AppIcon { id: $id, stable: png!($id, ""), nightly: png!($id, "-nightly") }),*]
    };
}

/// Same ids and order as `APP_ICONS` in `src/lib/appIcons.ts`; "default" is the app's own icon.
const ICONS: [AppIcon; 17] = icons![
    "flow_red",
    "flow_light",
    "flow_play",
    "amoled",
    "monochrome",
    "ghost",
    "material_you",
    "material_sky",
    "material_mint",
    "expressive_scallop",
    "expressive_segmented",
    "expressive_play",
    "expressive_sky",
    "expressive_mint",
    "expressive_cookie",
    "expressive_oval",
    "expressive_pill",
];

/// The picked icon's PNG for this build's channel, or `None` for the app's own icon.
static CHOSEN: Mutex<Option<&'static [u8]>> = Mutex::new(None);

/// The picture for a saved setting value. Anything unknown, such as an id a newer version wrote,
/// falls back to the app's own icon.
fn picked(value: Option<&str>, nightly: bool) -> Option<Picked> {
    let icon = ICONS.iter().find(|icon| Some(icon.id) == value)?;
    Some(if nightly {
        Picked {
            name: format!("{}-nightly", icon.id),
            png: icon.nightly,
        }
    } else {
        Picked {
            name: icon.id.to_string(),
            png: icon.stable,
        }
    })
}

fn is_nightly<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.config().identifier.ends_with(".nightly")
}

/// Shows the icon a saved setting value names, now and in windows opened later.
pub fn apply<R: Runtime>(app: &AppHandle<R>, value: Option<&str>) {
    let picked = picked(value, is_nightly(app));
    let png = picked.as_ref().map(|picked| picked.png);
    *CHOSEN.lock().unwrap_or_else(PoisonError::into_inner) = png;
    tracing::info!(icon = value.unwrap_or("default"), "app_icon_applied");

    #[cfg(target_os = "macos")]
    if let Err(error) = app.run_on_main_thread(move || macos::set_dock_icon(png)) {
        tracing::warn!(%error, "could not change the Dock icon");
    }

    #[cfg(not(target_os = "macos"))]
    for window in app.webview_windows().values() {
        apply_to_window(window);
    }

    super::launcher_icon::update(app, picked);
}

/// Gives a newly opened window the picked icon. macOS windows show none, so there it does nothing.
pub fn apply_to_window<R: Runtime>(window: &WebviewWindow<R>) {
    if cfg!(target_os = "macos") {
        return;
    }
    let png = *CHOSEN.lock().unwrap_or_else(PoisonError::into_inner);
    let icon = match png {
        Some(png) => decode(png),
        None => window.app_handle().default_window_icon().cloned(),
    };
    if let Some(icon) = icon
        && let Err(error) = window.set_icon(icon)
    {
        tracing::warn!(window = window.label(), %error, "could not change the window icon");
    }
}

fn decode(png: &[u8]) -> Option<Image<'static>> {
    match image::load_from_memory_with_format(png, image::ImageFormat::Png) {
        Ok(decoded) => {
            let rgba = decoded.into_rgba8();
            let (width, height) = rgba.dimensions();
            Some(Image::new_owned(rgba.into_raw(), width, height))
        }
        Err(error) => {
            tracing::warn!(%error, "could not read an app icon");
            None
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};

    /// Sets the Dock icon for as long as the app runs; `None` goes back to the bundle's icon.
    /// Runs on the main thread.
    pub fn set_dock_icon(png: Option<&'static [u8]>) {
        // SAFETY: AppKit calls on the main thread. `initWithData:` returns a +1 image that
        // `Retained` releases after the application has retained its own reference.
        unsafe {
            let application: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
            let image = png.and_then(|png| {
                let data: *mut AnyObject = msg_send![
                    class!(NSData),
                    dataWithBytes: png.as_ptr().cast::<std::ffi::c_void>(),
                    length: png.len()
                ];
                let image: *mut AnyObject = msg_send![class!(NSImage), alloc];
                let image: *mut AnyObject = msg_send![image, initWithData: data];
                Retained::from_raw(image)
            });
            let pointer = image.as_ref().map_or(std::ptr::null_mut(), |image| {
                Retained::as_ptr(image).cast_mut()
            });
            let _: () = msg_send![application, setApplicationIconImage: pointer];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_icon_has_a_stable_and_a_nightly_picture() {
        for icon in &ICONS {
            assert!(icon.stable.starts_with(b"\x89PNG"), "{}", icon.id);
            assert!(icon.nightly.starts_with(b"\x89PNG"), "{}", icon.id);
            assert_ne!(icon.stable, icon.nightly, "{}", icon.id);
            assert!(decode(icon.stable).is_some(), "{}", icon.id);
        }
    }

    #[test]
    fn picks_the_channel_s_picture() {
        let stable = picked(Some("ghost"), false).unwrap();
        assert_eq!(
            (stable.name.as_str(), stable.png),
            ("ghost", ICONS[5].stable)
        );
        let nightly = picked(Some("ghost"), true).unwrap();
        assert_eq!(
            (nightly.name.as_str(), nightly.png),
            ("ghost-nightly", ICONS[5].nightly)
        );
    }

    #[test]
    fn the_default_and_unknown_ids_keep_the_app_s_own_icon() {
        assert!(picked(None, false).is_none());
        assert!(picked(Some("default"), false).is_none());
        assert!(picked(Some("not_an_icon"), true).is_none());
    }

    #[test]
    fn ids_match_the_settings_picker() {
        let source = include_str!("../../../src/lib/appIcons.ts");
        let ids: Vec<&str> = ICONS.iter().map(|icon| icon.id).collect();
        let listed: Vec<&str> = source
            .lines()
            .filter_map(|line| line.trim().strip_prefix("{ id: \""))
            .filter_map(|rest| rest.split('"').next())
            .filter(|id| *id != "default")
            .collect();
        assert_eq!(listed, ids);
    }
}

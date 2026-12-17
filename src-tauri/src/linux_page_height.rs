//! Keeps the page an even number of pixels tall under Wayland with the system title bar (#1005).
//!
//! With GTK drawing the title bar on Wayland and the web view compositing its layers, a page with
//! an odd height comes out blurry after a scroll; X11, compositing off, or another window height do
//! not. Only the height matters, so a one-pixel bottom margin on the web view whenever its space is
//! odd leaves the page even in every window state, maximized and full screen included, without
//! resizing the window.

/// The bottom margin, in GTK pixels, that leaves `space` GTK pixels at `scale` an even number of
/// device pixels tall.
pub fn margin_for(space: i32, scale: i32) -> i32 {
    if space <= 0 || scale.rem_euclid(2) == 0 {
        0
    } else {
        space.rem_euclid(2)
    }
}

/// Watches `window`'s web view and evens out its height while the window has the system title bar
/// under Wayland. Other backends and the top bar buttons are left alone.
#[cfg(target_os = "linux")]
pub fn watch<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use gtk::glib;
    use gtk::prelude::*;

    let result = window.with_webview(|webview| {
        let view: gtk::Widget = webview.inner().upcast();
        let on_wayland = view.display().type_().name() == "GdkWaylandDisplay";
        if !on_wayland {
            return;
        }
        view.connect_size_allocate(|view, allocation| {
            let current = view.margin_bottom();
            let decorated = view
                .toplevel()
                .and_then(|top| top.downcast::<gtk::Window>().ok())
                .is_some_and(|top| top.is_decorated());
            let wanted = if decorated {
                margin_for(allocation.height() + current, view.scale_factor())
            } else {
                0
            };
            if wanted != current {
                // A margin set during allocation would resize the view inside its own layout pass.
                let view = view.clone();
                glib::idle_add_local_once(move || view.set_margin_bottom(wanted));
            }
        });
    });
    if let Err(error) = result {
        tracing::warn!(%error, "page_height_watch_failed");
    }
}

#[cfg(test)]
mod tests {
    use super::margin_for;

    #[test]
    fn an_odd_height_loses_one_pixel() {
        assert_eq!(margin_for(1017, 1), 1);
        assert_eq!(margin_for(1018, 1), 0);
        assert_eq!(margin_for(601, 3), 1);
    }

    #[test]
    fn an_even_scale_is_always_even() {
        assert_eq!(margin_for(1017, 2), 0);
        assert_eq!(margin_for(1017, 4), 0);
    }

    #[test]
    fn no_space_needs_no_margin() {
        assert_eq!(margin_for(0, 1), 0);
        assert_eq!(margin_for(-3, 1), 0);
    }
}

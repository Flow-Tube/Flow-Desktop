//! Keeps a mouse wheel's scroll steps a whole number of pixels, so pages stay sharp (#1005).
//!
//! `WebKitGTK` scrolls `height^(2/3)` pixels, rounded down, for each wheel notch. The desktop can make
//! a notch any size, such as 1.5 on Plasma, and the product then often ends in half a pixel. A
//! scroller left between two pixels is drawn blurred until it moves again.

/// What the wheel has turned that has not scrolled yet, less than a pixel of it.
#[derive(Default)]
pub struct WheelSteps {
    carried: f64,
}

impl WheelSteps {
    /// The turn closest to `delta` notches that scrolls a view `height` pixels tall by whole
    /// pixels. What it leaves out is added to the next one, so slow turns still add up.
    pub fn whole(&mut self, delta: f64, height: i32) -> f64 {
        let step = f64::from(height.max(1)).powf(2.0 / 3.0).floor();
        let wanted = delta + self.carried;
        let whole = (wanted * step).round() / step;
        self.carried = wanted - whole;
        whole
    }
}

/// Evens out the wheel over `window`'s web view. Touchpads, which scroll by pixels already, are
/// left alone.
#[cfg(target_os = "linux")]
pub fn watch<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    let result = window.with_webview(|webview| {
        use gtk::prelude::*;
        attach(&webview.inner().upcast());
    });
    if let Err(error) = result {
        tracing::warn!(%error, "wheel_watch_failed");
    }
}

#[cfg(target_os = "linux")]
fn attach(view: &gtk::Widget) {
    use gtk::gdk::{InputSource, ScrollDirection};
    use gtk::glib::{Propagation, translate::ToGlibPtr};
    use gtk::prelude::*;

    let steps = std::cell::RefCell::new(WheelSteps::default());
    view.connect_scroll_event(move |view, event| {
        let from_mouse = event
            .source_device()
            .is_some_and(|device| device.source() == InputSource::Mouse);
        if !from_mouse || event.direction() != ScrollDirection::Smooth || event.is_stop() {
            return Propagation::Proceed;
        }
        let (across, down) = event.delta();
        let whole = steps.borrow_mut().whole(down, view.allocated_height());
        if whole == 0.0 && across == 0.0 {
            return Propagation::Stop;
        }
        let raw: *const gtk::gdk::ffi::GdkEventScroll = event.to_glib_none().0;
        // SAFETY: `event` is the scroll event GTK is delivering on this thread, borrowed and not
        // copied, and it is only read again by the web view's own handler after this one returns.
        unsafe {
            (*raw.cast_mut()).delta_y = whole;
        }
        Propagation::Proceed
    });
}

#[cfg(test)]
mod tests {
    use super::WheelSteps;

    #[test]
    fn every_step_is_whole_pixels() {
        // 990 px tall scrolls 99 px a notch, so 1.5 notches would be 148.5 px.
        let mut steps = WheelSteps::default();
        for _ in 0..4 {
            let pixels = steps.whole(1.5, 990) * 99.0;
            assert!((pixels - pixels.round()).abs() < 1e-9, "{pixels}");
        }
    }

    #[test]
    fn nothing_is_lost_over_many_turns() {
        let mut steps = WheelSteps::default();
        let scrolled: f64 = (0..1_000).map(|_| steps.whole(0.004, 990)).sum();
        assert!((scrolled - 4.0).abs() < 0.01, "{scrolled}");
    }

    #[test]
    fn a_whole_turn_stays_as_it_is() {
        let mut steps = WheelSteps::default();
        assert!((steps.whole(-1.0, 990) + 1.0).abs() < 1e-9);
        assert!(steps.whole(1.0, 0).is_finite());
    }
}

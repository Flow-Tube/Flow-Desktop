//! Trackpad phases for swipe navigation. `WebKit`'s wheel events carry no phase, so the page cannot
//! tell fingers lifting from the momentum that follows. `AppKit` can: a local monitor forwards
//! only the phase changes of trackpad scrolls, about three messages a gesture.

use block2::RcBlock;
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const PHASE_EVENT: &str = "trackpad-phase";

/// `NSEventMaskScrollWheel`.
const SCROLL_WHEEL_MASK: u64 = 1 << 22;
const PHASE_BEGAN: usize = 1;
const PHASE_ENDED: usize = 1 << 3;
const PHASE_CANCELLED: usize = 1 << 4;
/// `NSHapticFeedbackPatternAlignment` and `NSHapticFeedbackPerformanceTimeNow`.
const HAPTIC_ALIGNMENT: isize = 1;
const HAPTIC_NOW: usize = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Began,
    Ended,
    Momentum,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PhasePayload {
    phase: Phase,
    natural_scrolling: bool,
}

/// The phase change one scroll event marks, if any. Mice send neither phase.
fn phase_change(phase: usize, momentum_phase: usize) -> Option<Phase> {
    if phase & PHASE_BEGAN != 0 {
        Some(Phase::Began)
    } else if phase & (PHASE_ENDED | PHASE_CANCELLED) != 0 {
        Some(Phase::Ended)
    } else if momentum_phase & PHASE_BEGAN != 0 {
        Some(Phase::Momentum)
    } else {
        None
    }
}

/// Every window's page hears the phases; only the one under the fingers has a swipe to apply them to.
pub fn install(app: &AppHandle) {
    let app = app.clone();
    let handler = RcBlock::new(move |event: *mut AnyObject| -> *mut AnyObject {
        // SAFETY: AppKit calls the monitor on the main thread with a live scroll-wheel NSEvent.
        if let Some(scroll) = unsafe { event.as_ref() } {
            let phase: usize = unsafe { msg_send![scroll, phase] };
            let momentum_phase: usize = unsafe { msg_send![scroll, momentumPhase] };
            let precise: bool = unsafe { msg_send![scroll, hasPreciseScrollingDeltas] };
            if let (Some(phase), true) = (phase_change(phase, momentum_phase), precise) {
                let inverted: bool = unsafe { msg_send![scroll, isDirectionInvertedFromDevice] };
                let payload = PhasePayload {
                    phase,
                    natural_scrolling: inverted,
                };
                if let Err(error) = app.emit(PHASE_EVENT, payload) {
                    tracing::debug!(%error, "trackpad_phase_emit_failed");
                }
            }
        }
        // The event goes on to the webview untouched.
        event
    });
    // SAFETY: a class method that copies the block and returns an opaque token. The monitor stays
    // for the life of the app, so the token is never removed.
    let monitor: *mut AnyObject = unsafe {
        msg_send![class!(NSEvent), addLocalMonitorForEventsMatchingMask: SCROLL_WHEEL_MASK, handler: &*handler]
    };
    if monitor.is_null() {
        tracing::warn!("trackpad_phase_monitor_unavailable");
    }
}

/// A light tap on Force Touch trackpads, as when a swipe crosses the line. Follows the system's
/// haptic setting; other trackpads do nothing. Call on the main thread.
pub fn haptic_tick() {
    // SAFETY: called on the main thread (see commands/gestures.rs); the performer is a shared
    // singleton.
    unsafe {
        let performer: *mut AnyObject =
            msg_send![class!(NSHapticFeedbackManager), defaultPerformer];
        if let Some(performer) = performer.as_ref() {
            let _: () = msg_send![performer, performFeedbackPattern: HAPTIC_ALIGNMENT, performanceTime: HAPTIC_NOW];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_phase_changes_a_swipe_needs() {
        assert_eq!(phase_change(PHASE_BEGAN, 0), Some(Phase::Began));
        assert_eq!(phase_change(PHASE_ENDED, 0), Some(Phase::Ended));
        assert_eq!(phase_change(PHASE_CANCELLED, 0), Some(Phase::Ended));
        assert_eq!(phase_change(0, PHASE_BEGAN), Some(Phase::Momentum));
    }

    #[test]
    fn ignores_moves_and_mice() {
        // NSEventPhaseChanged during the swipe, momentum Changed after it, and a mouse wheel.
        assert_eq!(phase_change(1 << 2, 0), None);
        assert_eq!(phase_change(0, 1 << 2), None);
        assert_eq!(phase_change(0, 0), None);
    }
}

//! SPIKE: a native `AVPlayer` for iOS, shown in an `AVPlayerViewController` at the top of the screen.
//!
//! Why: a `<video>` in a web view cannot ask iOS to float it when the app is left. An
//! `AVPlayerViewController` can (`canStartPictureInPictureAutomaticallyFromInline`), which is what
//! gives the swipe-up-to-leave Picture in Picture that YouTube's own app has.
//!
//! This is only the test of that idea: it plays one URL (the page picks a muxed H.264 stream from
//! Flow's local proxy), reports its state, and says where it stopped when closed. It touches nothing
//! of the normal player. Only compiled for iOS, and only from src-tauri/src/ (see ios-immersive.py).

use std::ffi::{CStr, CString, c_char};
use std::sync::atomic::{AtomicPtr, Ordering};
use std::time::Duration;

use objc2::encode::{Encode, Encoding};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use tauri::AppHandle;

// `AVPlayerViewController` lives in AVKit. (AVFoundation is linked by ios_chrome.rs.)
#[link(name = "AVKit", kind = "framework")]
#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {}

/// The player and its view controller while one is open, or null. Main thread only.
static PLAYER: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static CONTROLLER: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}
// SAFETY: matches the layout and encoding of CoreGraphics' `CGPoint`.
unsafe impl Encode for CGPoint {
    const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize {
    width: f64,
    height: f64,
}
// SAFETY: matches the layout and encoding of CoreGraphics' `CGSize`.
unsafe impl Encode for CGSize {
    const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}
// SAFETY: matches the layout and encoding of CoreGraphics' `CGRect`.
unsafe impl Encode for CGRect {
    const ENCODING: Encoding = Encoding::Struct("CGRect", &[CGPoint::ENCODING, CGSize::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
struct UIEdgeInsets {
    top: f64,
    left: f64,
    bottom: f64,
    right: f64,
}
// SAFETY: matches the layout and encoding of UIKit's `UIEdgeInsets`.
unsafe impl Encode for UIEdgeInsets {
    const ENCODING: Encoding = Encoding::Struct(
        "UIEdgeInsets",
        &[f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING],
    );
}

/// CoreMedia's `CMTime`: `value / timescale` seconds, valid while `flags` has bit 0 set.
#[repr(C)]
#[derive(Clone, Copy)]
struct CMTime {
    value: i64,
    timescale: i32,
    flags: u32,
    epoch: i64,
}
// SAFETY: matches the layout and encoding of CoreMedia's `CMTime`.
unsafe impl Encode for CMTime {
    const ENCODING: Encoding = Encoding::Struct(
        "?",
        &[i64::ENCODING, i32::ENCODING, u32::ENCODING, i64::ENCODING],
    );
}

const CM_TIME_VALID: u32 = 1;

fn cm_time(seconds: f64) -> CMTime {
    CMTime {
        value: (seconds.max(0.0) * 1000.0) as i64,
        timescale: 1000,
        flags: CM_TIME_VALID,
        epoch: 0,
    }
}

fn cm_seconds(time: CMTime) -> f64 {
    if time.flags & CM_TIME_VALID == 0 || time.timescale <= 0 {
        return 0.0;
    }
    time.value as f64 / f64::from(time.timescale)
}

/// The window's root view controller, or null before there is one. Main thread only.
fn root_view_controller() -> *mut AnyObject {
    // SAFETY: UIKit calls on the main thread. A message to nil returns nil.
    unsafe {
        let application: *mut AnyObject = msg_send![class!(UIApplication), sharedApplication];
        let mut window: *mut AnyObject = msg_send![application, keyWindow];
        if window.is_null() {
            let windows: *mut AnyObject = msg_send![application, windows];
            window = msg_send![windows, firstObject];
        }
        msg_send![window, rootViewController]
    }
}

/// An `NSString` as a Rust string, or empty for nil.
///
/// SAFETY: `string` must be nil or a live `NSString`.
unsafe fn rust_string(string: *mut AnyObject) -> String {
    if string.is_null() {
        return String::new();
    }
    // SAFETY: per the contract; `UTF8String` is valid until the next autorelease pool drain and is
    // copied out at once.
    unsafe {
        let chars: *const c_char = msg_send![string, UTF8String];
        if chars.is_null() {
            return String::new();
        }
        CStr::from_ptr(chars).to_string_lossy().into_owned()
    }
}

/// Takes down the player if there is one: out of the window, stopped, released. Returns where it was, in seconds.
fn close_on_main() -> f64 {
    let player = PLAYER.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let controller = CONTROLLER.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let mut seconds = 0.0;
    // SAFETY: both pointers are the ones `open_on_main` made from its own references, so taking those
    // references back and dropping them balances them. Everything here runs on the main thread.
    unsafe {
        if !player.is_null() {
            let time: CMTime = msg_send![player, currentTime];
            seconds = cm_seconds(time);
            let _: () = msg_send![player, pause];
        }
        if !controller.is_null() {
            let nothing: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![controller, setPlayer: nothing];
            let _: () = msg_send![controller, willMoveToParentViewController: nothing];
            let view: *mut AnyObject = msg_send![controller, view];
            let _: () = msg_send![view, removeFromSuperview];
            let _: () = msg_send![controller, removeFromParentViewController];
            drop(Retained::from_raw(controller));
        }
        if !player.is_null() {
            drop(Retained::from_raw(player));
        }
    }
    seconds
}

/// Puts a player for `url` in the top of the window, starting at `start` seconds, and plays it.
fn open_on_main(url: &str, start: f64) -> Result<(), String> {
    close_on_main();
    let c_url = CString::new(url).map_err(|_| "the address has a stray zero byte".to_string())?;
    // SAFETY: UIKit/AVFoundation calls on the main thread. The player and the controller are each kept
    // alive by one reference turned into a raw pointer here and given back in `close_on_main`.
    unsafe {
        let text: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c_url.as_ptr()];
        let address: *mut AnyObject = msg_send![class!(NSURL), URLWithString: text];
        if address.is_null() {
            return Err("the address is not a valid URL".to_string());
        }
        let root = root_view_controller();
        if root.is_null() {
            return Err("no window to show the player in".to_string());
        }

        let allocated: Allocated<AnyObject> = msg_send![class!(AVPlayer), alloc];
        let created: Option<Retained<AnyObject>> = msg_send![allocated, initWithURL: address];
        let Some(player) = created else {
            return Err("AVPlayer could not be created".to_string());
        };
        let player = Retained::into_raw(player);

        let allocated: Allocated<AnyObject> = msg_send![class!(AVPlayerViewController), alloc];
        let created: Option<Retained<AnyObject>> = msg_send![allocated, init];
        let Some(controller) = created else {
            drop(Retained::from_raw(player));
            return Err("AVPlayerViewController could not be created".to_string());
        };
        let controller = Retained::into_raw(controller);

        let _: () = msg_send![controller, setPlayer: player];
        let _: () = msg_send![controller, setAllowsPictureInPicturePlayback: Bool::YES];
        // The point of the spike: floats the video by itself when the app is swiped away.
        let _: () = msg_send![controller, setCanStartPictureInPictureAutomaticallyFromInline: Bool::YES];

        let root_view: *mut AnyObject = msg_send![root, view];
        let insets: UIEdgeInsets = msg_send![root_view, safeAreaInsets];
        let bounds: CGRect = msg_send![root_view, bounds];
        let frame = CGRect {
            origin: CGPoint { x: 0.0, y: insets.top },
            size: CGSize {
                width: bounds.size.width,
                height: bounds.size.width * 9.0 / 16.0,
            },
        };
        let view: *mut AnyObject = msg_send![controller, view];
        let _: () = msg_send![view, setFrame: frame];
        // While iOS hands the video to the floating window the picture goes blank for a moment; black
        // there, instead of whatever lies behind, keeps that from showing as a flash.
        let black: *mut AnyObject = msg_send![class!(UIColor), blackColor];
        let _: () = msg_send![view, setBackgroundColor: black];
        let _: () = msg_send![view, setClipsToBounds: Bool::YES];
        let _: () = msg_send![root, addChildViewController: controller];
        let _: () = msg_send![root_view, addSubview: view];
        let _: () = msg_send![controller, didMoveToParentViewController: root];

        if start > 1.0 {
            let _: () = msg_send![player, seekToTime: cm_time(start)];
        }
        let _: () = msg_send![player, play];

        PLAYER.store(player, Ordering::Release);
        CONTROLLER.store(controller, Ordering::Release);
    }
    Ok(())
}

/// One line on how the player is doing, for the page to show: whether it is playing, where, and why not.
fn status_on_main() -> String {
    let player = PLAYER.load(Ordering::Acquire);
    if player.is_null() {
        return "closed".to_string();
    }
    // SAFETY: `player` is live while it is stored; main thread.
    unsafe {
        let rate: f32 = msg_send![player, rate];
        let control: isize = msg_send![player, timeControlStatus];
        let time: CMTime = msg_send![player, currentTime];
        let item: *mut AnyObject = msg_send![player, currentItem];
        let mut item_status: isize = 0;
        let mut error = String::new();
        if !item.is_null() {
            item_status = msg_send![item, status];
            let failure: *mut AnyObject = msg_send![item, error];
            if !failure.is_null() {
                let description: *mut AnyObject = msg_send![failure, localizedDescription];
                error = rust_string(description);
            }
        }
        let control = match control {
            0 => "paused",
            1 => "waiting",
            _ => "playing",
        };
        let item_status = match item_status {
            1 => "ready",
            2 => "FAILED",
            _ => "loading",
        };
        let mut line = format!("{item_status} {control} rate={rate:.1} t={:.1}s", cm_seconds(time));
        if !error.is_empty() {
            line.push_str(" err=");
            line.push_str(&error);
        }
        line
    }
}

/// Runs `work` on the main thread and waits briefly for its answer.
fn on_main<T: Send + 'static>(
    app: &AppHandle,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = sender.send(work());
    })
    .map_err(|error| error.to_string())?;
    receiver
        .recv_timeout(Duration::from_millis(1500))
        .map_err(|error| error.to_string())
}

/// Opens the native player on `url` at `start` seconds, replacing any that is open.
#[tauri::command]
pub async fn native_player_open(app: AppHandle, url: String, start: f64) -> Result<(), String> {
    on_main(&app, move || open_on_main(&url, start))?
}

/// Closes the native player and returns where it had got to, in seconds.
#[tauri::command]
pub async fn native_player_close(app: AppHandle) -> Result<f64, String> {
    on_main(&app, close_on_main)
}

/// One line on how the native player is doing, or `closed`.
#[tauri::command]
pub async fn native_player_status(app: AppHandle) -> Result<String, String> {
    on_main(&app, status_on_main)
}

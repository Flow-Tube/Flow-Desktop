//! Native `AVPlayer` for iOS, drawn BEHIND the web view.
//!
//! Why: a `<video>` in a web view cannot ask iOS to float it when the app is left. An
//! `AVPlayerViewController` can (`canStartPictureInPictureAutomaticallyFromInline`), which is what
//! gives the swipe-up-to-leave Picture in Picture that YouTube's own app has.
//!
//! The native picture sits under the web view and the web view is made see-through, so Flow's own
//! controls, gestures and subtitles stay on top, in the page, as before. The page tells this side where
//! the player is (`native_player_set_frame`). Only compiled for iOS, and only from src-tauri/src/ (see
//! ios-immersive.py).

use std::ffi::{CStr, CString, c_char};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, Ordering};
use std::time::Duration;

use objc2::encode::{Encode, Encoding};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send, sel};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::ios_chrome::{on_main_thread, root_view_controller, set_playback_audio_session};

// `AVPlayerViewController` lives in AVKit; the web view is WebKit's.
#[link(name = "AVKit", kind = "framework")]
#[link(name = "AVFoundation", kind = "framework")]
#[link(name = "WebKit", kind = "framework")]
unsafe extern "C" {}

/// The player and its view controller while one is open, or null. Main thread only.
static PLAYER: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static CONTROLLER: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
/// The app's web view while the player is open (it lives as long as the app; not owned here), and what
/// it and its parents looked like before they were made see-through, to put back on close.
static WEB_VIEW: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_WEB_OPAQUE: AtomicBool = AtomicBool::new(true);
static SAVED_WEB_BACKGROUND: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_SCROLL_BACKGROUND: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_ROOT_BACKGROUND: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
/// The speed to play at (an `f32`'s bits). AVPlayer starts playing as soon as its rate is set above zero,
/// so the speed is kept here and applied when playback starts or, if it is playing, at once.
static DESIRED_RATE: AtomicU32 = AtomicU32::new(0x3F80_0000); // 1.0

/// For the main-thread work the app lifecycle schedules (`keep_sound_in_background`).
static APP: OnceLock<AppHandle> = OnceLock::new();
/// Whether the video was playing as the app was left.
static PLAYING_AS_LEFT: AtomicBool = AtomicBool::new(false);
/// Whether the player was taken off its view so that its sound could go on in the background.
static DETACHED_FOR_SOUND: AtomicBool = AtomicBool::new(false);
/// How long after the app went to the background the player is looked at: by then it floats in Picture
/// in Picture and plays, or iOS has paused it for having no one to show the picture to.
const BACKGROUND_SETTLE: Duration = Duration::from_millis(1200);

/// Setting up the first `AVPlayerViewController` and taking it down can keep the main thread longer
/// than a status call may wait.
const OPEN_CLOSE_TIMEOUT: Duration = Duration::from_secs(5);
const FORWARD_BUFFER_SECONDS: f64 = 30.0;

fn desired_rate() -> f32 {
    f32::from_bits(DESIRED_RATE.load(Ordering::Acquire))
}

/// How the player starts: playing or paused, how fast, how loud, the largest picture it may pick,
/// and what the lock screen calls it.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    autoplay: bool,
    rate: f64,
    volume: f64,
    muted: bool,
    /// The longest side, in pixels, of the quality AVPlayer may pick; 0 leaves it free.
    #[serde(default)]
    max_size: f64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    artist: String,
}

/// How the player is doing, for the page's stand-in for the `<video>` element to report.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerState {
    time: f64,
    duration: f64,
    rate: f64,
    playing: bool,
    waiting: bool,
    ready: bool,
    failed: bool,
    error: String,
    ended: bool,
    width: f64,
    height: f64,
    buffered_end: f64,
    /// A live broadcast: no duration, and a window that moves.
    live: bool,
    seekable_start: f64,
    seekable_end: f64,
}

/// Where the player is on the page, in page pixels (which are points), from the page's top left.
#[derive(Clone, Deserialize)]
pub struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    radius: f64,
}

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

/// CoreMedia's `CMTimeRange`: a start and a duration.
#[repr(C)]
#[derive(Clone, Copy)]
struct CMTimeRange {
    start: CMTime,
    duration: CMTime,
}
// SAFETY: matches the layout and encoding of CoreMedia's `CMTimeRange`.
unsafe impl Encode for CMTimeRange {
    const ENCODING: Encoding = Encoding::Struct("?", &[CMTime::ENCODING, CMTime::ENCODING]);
}

const CM_TIME_VALID: u32 = 1;
/// Positive infinity, negative infinity and indefinite (a live stream's duration): not a number of seconds.
const CM_TIME_NOT_FINITE: u32 = (1 << 2) | (1 << 3) | (1 << 4);
/// A live stream's duration.
const CM_TIME_INDEFINITE: u32 = 1 << 4;

fn cm_time(seconds: f64) -> CMTime {
    CMTime {
        value: (seconds.max(0.0) * 1000.0) as i64,
        timescale: 1000,
        flags: CM_TIME_VALID,
        epoch: 0,
    }
}

fn cm_seconds(time: CMTime) -> f64 {
    if time.flags & CM_TIME_VALID == 0 || time.flags & CM_TIME_NOT_FINITE != 0 || time.timescale <= 0 {
        return 0.0;
    }
    time.value as f64 / f64::from(time.timescale)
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

/// An `NSString` for `text`, or nil if it holds a zero byte.
///
/// SAFETY: main thread or an autorelease pool around the call.
unsafe fn ns_string(text: &str) -> *mut AnyObject {
    let Ok(text) = CString::new(text) else {
        return std::ptr::null_mut();
    };
    // SAFETY: a valid C string; the result is autoreleased.
    unsafe { msg_send![class!(NSString), stringWithUTF8String: text.as_ptr()] }
}

/// Gives the item the video's title and channel, which the lock screen and Control Center show while
/// it plays.
///
/// SAFETY: `item` must be a live `AVPlayerItem`. Main thread.
unsafe fn set_now_playing_metadata(item: *mut AnyObject, title: &str, artist: &str) {
    // SAFETY: per the contract; every object made here is owned by the array or autoreleased.
    unsafe {
        let responds: Bool = msg_send![item, respondsToSelector: sel!(setExternalMetadata:)];
        if !responds.as_bool() {
            return;
        }
        let entries: *mut AnyObject = msg_send![class!(NSMutableArray), array];
        for (identifier, value) in [("common/title", title), ("common/artist", artist)] {
            let value = value.trim();
            if value.is_empty() {
                continue;
            }
            let value = ns_string(value);
            let allocated: Allocated<AnyObject> = msg_send![class!(AVMutableMetadataItem), alloc];
            let created: Option<Retained<AnyObject>> = msg_send![allocated, init];
            let Some(entry) = created else { continue };
            let _: () = msg_send![&*entry, setIdentifier: ns_string(identifier)];
            let _: () = msg_send![&*entry, setValue: value];
            let _: () = msg_send![&*entry, setExtendedLanguageTag: ns_string("und")];
            let _: () = msg_send![entries, addObject: &*entry];
        }
        let _: () = msg_send![item, setExternalMetadata: entries];
    }
}

/// Makes the app's audio session a playing one, active. WebKit sets the session from the page's own media
/// and turns it away from playback once the page's video is paused, which is what handing it to the
/// native player does; iOS then neither floats the native video nor lets it play on in the background.
/// Main thread.
fn activate_playback() {
    set_playback_audio_session();
    // SAFETY: AVAudioSession calls on the main thread; `error` is only written to by the call.
    unsafe {
        let session: *mut AnyObject = msg_send![class!(AVAudioSession), sharedInstance];
        if session.is_null() {
            return;
        }
        let mut error: *mut AnyObject = std::ptr::null_mut();
        let done: Bool = msg_send![session, setActive: Bool::YES, error: &mut error];
        if !done.as_bool() {
            tracing::warn!("[native-player] could not activate the audio session");
        }
    }
}

/// Keeps AVPlayer to qualities whose picture is at most `size` pixels on its longer side, as the quality
/// menu asks; 0 lets it pick any.
///
/// SAFETY: `item` must be a live `AVPlayerItem`. Main thread.
unsafe fn cap_quality(item: *mut AnyObject, size: f64) {
    let size = size.max(0.0);
    // SAFETY: per the contract.
    unsafe {
        let _: () = msg_send![item, setPreferredMaximumResolution: CGSize { width: size, height: size }];
    }
}

/// Keeps a reference to `object` in `slot` (null for nil), to put back later.
///
/// SAFETY: `object` must be nil or a live object.
unsafe fn keep(slot: &AtomicPtr<AnyObject>, object: *mut AnyObject) {
    // SAFETY: per the contract.
    let kept = unsafe { Retained::retain(object) }.map_or(std::ptr::null_mut(), Retained::into_raw);
    slot.store(kept, Ordering::Release);
}

/// Takes the reference out of `slot` and gives it back to the caller to use, then let go of.
fn take(slot: &AtomicPtr<AnyObject>) -> Option<Retained<AnyObject>> {
    let object = slot.swap(std::ptr::null_mut(), Ordering::AcqRel);
    // SAFETY: only `keep` fills the slot, with a reference it made.
    unsafe { Retained::from_raw(object) }
}

/// The web view among `view` and the views under it, or null.
///
/// SAFETY: `view` must be nil or a live view. Main thread.
unsafe fn find_web_view(view: *mut AnyObject, depth: u32) -> *mut AnyObject {
    if view.is_null() || depth > 4 {
        return std::ptr::null_mut();
    }
    // SAFETY: per the contract.
    unsafe {
        let is_web_view: Bool = msg_send![view, isKindOfClass: class!(WKWebView)];
        if is_web_view.as_bool() {
            return view;
        }
        let children: *mut AnyObject = msg_send![view, subviews];
        let count: usize = msg_send![children, count];
        for index in 0..count {
            let child: *mut AnyObject = msg_send![children, objectAtIndex: index];
            let found = find_web_view(child, depth + 1);
            if !found.is_null() {
                return found;
            }
        }
    }
    std::ptr::null_mut()
}

/// Puts the player's view where the page says the player is.
///
/// SAFETY: both views must be live. Main thread.
unsafe fn apply_frame(view: *mut AnyObject, web_view: *mut AnyObject, frame: &Frame) {
    // SAFETY: per the contract.
    unsafe {
        let web_frame: CGRect = msg_send![web_view, frame];
        let rect = CGRect {
            origin: CGPoint {
                x: web_frame.origin.x + frame.x,
                y: web_frame.origin.y + frame.y,
            },
            size: CGSize {
                width: frame.width.max(0.0),
                height: frame.height.max(0.0),
            },
        };
        let _: () = msg_send![view, setFrame: rect];
        let layer: *mut AnyObject = msg_send![view, layer];
        let _: () = msg_send![layer, setCornerRadius: frame.radius.max(0.0)];
    }
}

/// Makes the web view see-through so the player behind it shows where the page leaves a hole, and
/// paints what is behind the page in `backdrop`.
///
/// SAFETY: both views must be live. Main thread.
unsafe fn make_see_through(web_view: *mut AnyObject, root_view: *mut AnyObject, backdrop: [f64; 3]) {
    // SAFETY: per the contract.
    unsafe {
        let opaque: Bool = msg_send![web_view, isOpaque];
        SAVED_WEB_OPAQUE.store(opaque.as_bool(), Ordering::Release);
        let web_background: *mut AnyObject = msg_send![web_view, backgroundColor];
        keep(&SAVED_WEB_BACKGROUND, web_background);
        let scroll_view: *mut AnyObject = msg_send![web_view, scrollView];
        let scroll_background: *mut AnyObject = msg_send![scroll_view, backgroundColor];
        keep(&SAVED_SCROLL_BACKGROUND, scroll_background);
        let root_background: *mut AnyObject = msg_send![root_view, backgroundColor];
        keep(&SAVED_ROOT_BACKGROUND, root_background);

        let clear: *mut AnyObject = msg_send![class!(UIColor), clearColor];
        let _: () = msg_send![web_view, setOpaque: Bool::NO];
        let _: () = msg_send![web_view, setBackgroundColor: clear];
        let _: () = msg_send![scroll_view, setOpaque: Bool::NO];
        let _: () = msg_send![scroll_view, setBackgroundColor: clear];
        let color: *mut AnyObject = msg_send![
            class!(UIColor),
            colorWithRed: backdrop[0],
            green: backdrop[1],
            blue: backdrop[2],
            alpha: 1.0_f64
        ];
        let _: () = msg_send![root_view, setBackgroundColor: color];
    }
}

/// Puts back what `make_see_through` changed.
///
/// SAFETY: both views must be live. Main thread.
unsafe fn make_opaque_again(web_view: *mut AnyObject, root_view: *mut AnyObject) {
    let web_background = take(&SAVED_WEB_BACKGROUND);
    let scroll_background = take(&SAVED_SCROLL_BACKGROUND);
    let root_background = take(&SAVED_ROOT_BACKGROUND);
    let ptr = |kept: &Option<Retained<AnyObject>>| {
        kept.as_ref().map_or(std::ptr::null_mut(), |object| Retained::as_ptr(object).cast_mut())
    };
    // SAFETY: per the contract; the colours are kept alive by the references above.
    unsafe {
        let scroll_view: *mut AnyObject = msg_send![web_view, scrollView];
        let _: () = msg_send![web_view, setOpaque: Bool::new(SAVED_WEB_OPAQUE.load(Ordering::Acquire))];
        let _: () = msg_send![web_view, setBackgroundColor: ptr(&web_background)];
        let _: () = msg_send![scroll_view, setBackgroundColor: ptr(&scroll_background)];
        let _: () = msg_send![root_view, setBackgroundColor: ptr(&root_background)];
    }
}

/// Takes down the player if there is one: out of the window, stopped, released, the web view opaque
/// again. Returns where it was, in seconds.
fn close_on_main() -> f64 {
    DETACHED_FOR_SOUND.store(false, Ordering::Release);
    let player = PLAYER.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let controller = CONTROLLER.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let web_view = WEB_VIEW.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let mut seconds = 0.0;
    // SAFETY: the pointers are the ones `open_on_main` made from its own references, so taking those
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
        if !web_view.is_null() {
            let root = root_view_controller();
            let root_view: *mut AnyObject = msg_send![root, view];
            make_opaque_again(web_view, root_view);
        }
        if !player.is_null() {
            drop(Retained::from_raw(player));
        }
    }
    seconds
}

/// Puts a player for `url` behind the web view at `frame`, starting at `start` seconds, and plays it.
fn open_on_main(url: &str, start: f64, frame: &Frame, backdrop: [f64; 3], settings: &Settings) -> Result<(), String> {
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
        let root_view: *mut AnyObject = msg_send![root, view];
        let web_view = find_web_view(root_view, 0);
        if web_view.is_null() {
            return Err("the web view was not found".to_string());
        }
        let parent: *mut AnyObject = msg_send![web_view, superview];
        if parent.is_null() {
            return Err("the web view is not in a window".to_string());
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
        // The point of all this: floats the video by itself when the app is swiped away.
        let _: () = msg_send![controller, setCanStartPictureInPictureAutomaticallyFromInline: Bool::YES];
        // Flow's own controls are in the page, over the picture.
        let _: () = msg_send![controller, setShowsPlaybackControls: Bool::NO];

        let view: *mut AnyObject = msg_send![controller, view];
        // While iOS hands the video to the floating window the picture goes blank for a moment; black
        // there, instead of whatever lies behind, keeps that from showing as a flash.
        let black: *mut AnyObject = msg_send![class!(UIColor), blackColor];
        let _: () = msg_send![view, setBackgroundColor: black];
        let _: () = msg_send![view, setClipsToBounds: Bool::YES];
        // Prevent UIKit autoresizing from stretching the view during device rotation before
        // `native_player_set_frame` arrives with the new layout rect.
        let _: () = msg_send![view, setAutoresizingMask: 0usize];
        apply_frame(view, web_view, frame);

        make_see_through(web_view, root_view, backdrop);
        let _: () = msg_send![root, addChildViewController: controller];
        // Under the web view, so that the page (and its touches) stay on top.
        let _: () = msg_send![parent, insertSubview: view, belowSubview: web_view];
        let _: () = msg_send![controller, didMoveToParentViewController: root];

        // Spectral keeps the voice's pitch at any speed, as the page's own video does.
        let item: *mut AnyObject = msg_send![player, currentItem];
        let spectral: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"Spectral".as_ptr()];
        let _: () = msg_send![item, setAudioTimePitchAlgorithm: spectral];
        // AVPlayer would otherwise fetch most of a long video ahead; half a minute keeps seeks quick
        // without spending mobile data on what may never be watched.
        let _: () = msg_send![item, setPreferredForwardBufferDuration: FORWARD_BUFFER_SECONDS];
        set_now_playing_metadata(item, &settings.title, &settings.artist);
        cap_quality(item, settings.max_size);

        DESIRED_RATE.store((settings.rate.clamp(0.25, 4.0) as f32).to_bits(), Ordering::Release);
        let _: () = msg_send![player, setVolume: settings.volume.clamp(0.0, 1.0) as f32];
        let _: () = msg_send![player, setMuted: Bool::new(settings.muted)];
        if start > 1.0 {
            let _: () = msg_send![player, seekToTime: cm_time(start)];
        }
        if settings.autoplay {
            activate_playback();
            let _: () = msg_send![player, setRate: desired_rate()];
        }

        PLAYER.store(player, Ordering::Release);
        CONTROLLER.store(controller, Ordering::Release);
        WEB_VIEW.store(web_view, Ordering::Release);
    }
    Ok(())
}

/// The player's full state, or none when there is no player.
fn state_on_main() -> Option<PlayerState> {
    let player = PLAYER.load(Ordering::Acquire);
    if player.is_null() {
        return None;
    }
    // SAFETY: `player` is live while it is stored; main thread.
    unsafe {
        let rate: f32 = msg_send![player, rate];
        let control: isize = msg_send![player, timeControlStatus];
        let time: CMTime = msg_send![player, currentTime];
        let time = cm_seconds(time);
        let item: *mut AnyObject = msg_send![player, currentItem];
        let mut state = PlayerState {
            time,
            duration: 0.0,
            rate: f64::from(rate),
            playing: control == 2,
            waiting: control == 1,
            ready: false,
            failed: false,
            error: String::new(),
            ended: false,
            width: 0.0,
            height: 0.0,
            buffered_end: 0.0,
            live: false,
            seekable_start: 0.0,
            seekable_end: 0.0,
        };
        if item.is_null() {
            return Some(state);
        }
        let item_status: isize = msg_send![item, status];
        state.ready = item_status == 1;
        state.failed = item_status == 2;
        if state.failed {
            let failure: *mut AnyObject = msg_send![item, error];
            if !failure.is_null() {
                let description: *mut AnyObject = msg_send![failure, localizedDescription];
                state.error = rust_string(description);
            }
        }
        let duration: CMTime = msg_send![item, duration];
        state.duration = cm_seconds(duration);
        state.live = duration.flags & CM_TIME_INDEFINITE != 0;
        let seekable: *mut AnyObject = msg_send![item, seekableTimeRanges];
        let seekable_count: usize = msg_send![seekable, count];
        if seekable_count > 0 {
            let first: *mut AnyObject = msg_send![seekable, objectAtIndex: 0_usize];
            let last: *mut AnyObject = msg_send![seekable, objectAtIndex: seekable_count - 1];
            let first: CMTimeRange = msg_send![first, CMTimeRangeValue];
            let last: CMTimeRange = msg_send![last, CMTimeRangeValue];
            state.seekable_start = cm_seconds(first.start);
            state.seekable_end = cm_seconds(last.start) + cm_seconds(last.duration);
        }
        let size: CGSize = msg_send![item, presentationSize];
        state.width = size.width;
        state.height = size.height;
        let ranges: *mut AnyObject = msg_send![item, loadedTimeRanges];
        let count: usize = msg_send![ranges, count];
        for index in 0..count {
            let value: *mut AnyObject = msg_send![ranges, objectAtIndex: index];
            let range: CMTimeRange = msg_send![value, CMTimeRangeValue];
            let start = cm_seconds(range.start);
            let end = start + cm_seconds(range.duration);
            if start <= time + 0.5 && time <= end && end > state.buffered_end {
                state.buffered_end = end;
            }
        }
        state.ended = state.duration > 0.0 && time >= state.duration - 0.15 && control == 0;
        Some(state)
    }
}

/// The app is about to be left (ios_chrome.rs tells): notes whether the video plays. Main thread.
pub(crate) fn note_leaving() {
    let player = PLAYER.load(Ordering::Acquire);
    let playing = !player.is_null() && {
        // SAFETY: live while stored; main thread.
        let control: isize = unsafe { msg_send![player, timeControlStatus] };
        control != 0
    };
    PLAYING_AS_LEFT.store(playing, Ordering::Release);
}

/// The app went to the background (ios_chrome.rs tells). Picture in Picture keeps a playing video going;
/// without it (the screen locked, or the system did not float it) iOS pauses a player whose picture no one
/// sees. Then the player is taken off its view and played on, so the sound carries on, as in YouTube's app.
/// Main thread.
pub(crate) fn keep_sound_in_background() {
    if !PLAYING_AS_LEFT.load(Ordering::Acquire) {
        return;
    }
    let Some(app) = APP.get().cloned() else {
        return;
    };
    std::thread::spawn(move || {
        std::thread::sleep(BACKGROUND_SETTLE);
        let _ = app.run_on_main_thread(play_on_without_picture);
    });
}

fn play_on_without_picture() {
    let player = PLAYER.load(Ordering::Acquire);
    let controller = CONTROLLER.load(Ordering::Acquire);
    if player.is_null() || controller.is_null() {
        return;
    }
    // SAFETY: both live while stored; main thread.
    unsafe {
        let application: *mut AnyObject = msg_send![class!(UIApplication), sharedApplication];
        let state: isize = msg_send![application, applicationState];
        let rate: f32 = msg_send![player, rate];
        // 2 is UIApplicationStateBackground; a playing player is floating or was never paused.
        if state != 2 || rate != 0.0 {
            return;
        }
        let nothing: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![controller, setPlayer: nothing];
        DETACHED_FOR_SOUND.store(true, Ordering::Release);
        activate_playback();
        let _: () = msg_send![player, setRate: desired_rate()];
    }
}

/// The app is active again (ios_chrome.rs tells): the player goes back on its view. Main thread.
pub(crate) fn bring_picture_back() {
    if !DETACHED_FOR_SOUND.swap(false, Ordering::AcqRel) {
        return;
    }
    let player = PLAYER.load(Ordering::Acquire);
    let controller = CONTROLLER.load(Ordering::Acquire);
    if player.is_null() || controller.is_null() {
        return;
    }
    // SAFETY: both live while stored; main thread.
    unsafe {
        let _: () = msg_send![controller, setPlayer: player];
    }
}

/// Plays at the wanted speed.
fn play_on_main() {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        activate_playback();
        // SAFETY: live while stored; main thread.
        unsafe {
            let _: () = msg_send![player, setRate: desired_rate()];
        }
    }
}

fn pause_on_main() {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        // SAFETY: live while stored; main thread.
        unsafe {
            let _: () = msg_send![player, pause];
        }
    }
}

/// Seeks to exactly `seconds` (skips and chapters must land where they say).
fn seek_on_main(seconds: f64) {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        let zero = cm_time(0.0);
        // SAFETY: live while stored; main thread.
        unsafe {
            let _: () = msg_send![player, seekToTime: cm_time(seconds), toleranceBefore: zero, toleranceAfter: zero];
        }
    }
}

/// Sets the wanted speed, and applies it at once if the player is going.
fn set_rate_on_main(rate: f64) {
    DESIRED_RATE.store((rate.clamp(0.25, 4.0) as f32).to_bits(), Ordering::Release);
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        // SAFETY: live while stored; main thread.
        unsafe {
            let current: f32 = msg_send![player, rate];
            if current != 0.0 {
                let _: () = msg_send![player, setRate: desired_rate()];
            }
        }
    }
}

fn set_volume_on_main(volume: f64, muted: bool) {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        // SAFETY: live while stored; main thread.
        unsafe {
            let _: () = msg_send![player, setVolume: volume.clamp(0.0, 1.0) as f32];
            let _: () = msg_send![player, setMuted: Bool::new(muted)];
        }
    }
}

/// Opens the native player behind the web view at `frame`, starting at `start` seconds, replacing any
/// that is open. `backdrop` is the page's own background colour, as red, green, blue from 0 to 1.
#[tauri::command]
pub async fn native_player_open(
    app: AppHandle,
    url: String,
    start: f64,
    frame: Frame,
    backdrop: [f64; 3],
    settings: Settings,
) -> Result<(), String> {
    let _ = APP.set(app.clone());
    on_main_thread(&app, OPEN_CLOSE_TIMEOUT, move || {
        open_on_main(&url, start, &frame, backdrop, &settings)
    })?
}

/// Moves the native player to where the page's player now is.
#[tauri::command]
pub fn native_player_set_frame(app: AppHandle, frame: Frame) -> Result<(), String> {
    app.run_on_main_thread(move || {
        let controller = CONTROLLER.load(Ordering::Acquire);
        let web_view = WEB_VIEW.load(Ordering::Acquire);
        if controller.is_null() || web_view.is_null() {
            return;
        }
        // SAFETY: both are live while stored; main thread.
        unsafe {
            let view: *mut AnyObject = msg_send![controller, view];
            apply_frame(view, web_view, &frame);
        }
    })
    .map_err(|error| error.to_string())
}

/// Closes the native player and returns where it had got to, in seconds.
#[tauri::command]
pub async fn native_player_close(app: AppHandle) -> Result<f64, String> {
    on_main_thread(&app, OPEN_CLOSE_TIMEOUT, close_on_main)
}

/// How the native player is doing in full, or none when it is closed.
#[tauri::command]
pub async fn native_player_state(app: AppHandle) -> Result<Option<PlayerState>, String> {
    on_main_thread(&app, Duration::from_millis(500), state_on_main)
}

#[tauri::command]
pub fn native_player_play(app: AppHandle) -> Result<(), String> {
    app.run_on_main_thread(play_on_main).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn native_player_pause(app: AppHandle) -> Result<(), String> {
    app.run_on_main_thread(pause_on_main).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn native_player_seek(app: AppHandle, seconds: f64) -> Result<(), String> {
    app.run_on_main_thread(move || seek_on_main(seconds)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn native_player_set_rate(app: AppHandle, rate: f64) -> Result<(), String> {
    app.run_on_main_thread(move || set_rate_on_main(rate)).map_err(|error| error.to_string())
}

/// Changes the largest quality the native player may pick (see `cap_quality`).
#[tauri::command]
pub fn native_player_set_max_size(app: AppHandle, size: f64) -> Result<(), String> {
    app.run_on_main_thread(move || {
        let player = PLAYER.load(Ordering::Acquire);
        if player.is_null() {
            return;
        }
        // SAFETY: live while stored; main thread.
        unsafe {
            let item: *mut AnyObject = msg_send![player, currentItem];
            if !item.is_null() {
                cap_quality(item, size);
            }
        }
    })
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn native_player_set_volume(app: AppHandle, volume: f64, muted: bool) -> Result<(), String> {
    app.run_on_main_thread(move || set_volume_on_main(volume, muted))
        .map_err(|error| error.to_string())
}

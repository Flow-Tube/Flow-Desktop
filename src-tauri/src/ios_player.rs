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

use std::ffi::{CStr, CString, c_char, c_int, c_void};
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, AtomicU64, Ordering};
use std::sync::{Mutex, Once, OnceLock};
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::encode::{Encode, Encoding};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};
use serde::{Deserialize, Serialize};

use crate::ios_chrome::{on_main_thread, root_view_controller, run_on_main};

// ios/FlowPlayback.m & ios/FlowCarPlayBridge.m, which say what each one does. Main thread only.
unsafe extern "C" {
    fn flow_playback_attach(controller: *mut AnyObject);
    fn flow_playback_detach();
    fn flow_playback_set_pip_callbacks(will_start: extern "C" fn(), failed: extern "C" fn());
    fn flow_playback_set_loop(enabled: Bool, rate: f32);
    fn flow_playback_problem(item: *mut AnyObject, reason: *mut c_char, size: usize) -> c_int;
    fn flow_playback_floats() -> Bool;
    fn flow_playback_toggle_pip() -> Bool;
    fn flow_playback_return_from_pip();
    fn flow_playback_activate_session() -> Bool;
    fn flow_playback_forget_interruption();
    fn flow_playback_while_leaving(seconds: f64, step: extern "C" fn() -> Bool);
    fn flow_carplay_audio_close();
    fn flow_carplay_release_remote_commands();
    fn flow_carplay_emit_remote_command(command: *const c_char);
}

// `AVPlayerViewController` lives in AVKit; the web view is WebKit's.
// `MediaPlayer.framework` is not always in Tauri's generated Xcode link list, so we load it via
// `dlopen` and resolve the `MPMediaItemProperty*` / `MPNowPlayingInfoProperty*` NSString globals
// via `dlsym` at runtime instead of emitting hard static-archive linker symbols.
#[link(name = "AVKit", kind = "framework")]
#[link(name = "WebKit", kind = "framework")]
unsafe extern "C" {}

#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {
    static AVMediaCharacteristicAudible: *mut AnyObject;
}

#[link(name = "CoreVideo", kind = "framework")]
unsafe extern "C" {
    static kCVPixelBufferPixelFormatTypeKey: *mut AnyObject;
    fn CVPixelBufferLockBaseAddress(pixel_buffer: *mut c_void, lock_flags: u64) -> i32;
    fn CVPixelBufferUnlockBaseAddress(pixel_buffer: *mut c_void, unlock_flags: u64) -> i32;
    fn CVPixelBufferGetWidth(pixel_buffer: *mut c_void) -> usize;
    fn CVPixelBufferGetHeight(pixel_buffer: *mut c_void) -> usize;
    fn CVPixelBufferGetBytesPerRow(pixel_buffer: *mut c_void) -> usize;
    fn CVPixelBufferGetBaseAddress(pixel_buffer: *mut c_void) -> *const u8;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRelease(cf: *mut c_void);
}

const K_CV_PIXEL_FORMAT_TYPE_32BGRA: u32 = 0x4247_5241;
const K_CV_PIXEL_BUFFER_LOCK_READ_ONLY: u64 = 1;

unsafe extern "C" {
    fn dlopen(filename: *const c_char, flag: c_int) -> *mut c_void;
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

const RTLD_LAZY: c_int = 0x1;
const RTLD_GLOBAL: c_int = 0x8;
const RTLD_DEFAULT: *mut c_void = (-2isize) as *mut c_void;

fn ensure_media_player_loaded() {
    static LOADED: Once = Once::new();
    LOADED.call_once(|| unsafe {
        let _ = dlopen(
            c"/System/Library/Frameworks/MediaPlayer.framework/MediaPlayer".as_ptr(),
            RTLD_LAZY | RTLD_GLOBAL,
        );
    });
}

/// Resolves an `NSString * const` exported global from `MediaPlayer.framework`.
unsafe fn mp_const(symbol: &'static CStr) -> *mut AnyObject {
    ensure_media_player_loaded();
    unsafe {
        let addr = dlsym(RTLD_DEFAULT, symbol.as_ptr());
        if addr.is_null() {
            return std::ptr::null_mut();
        }
        *(addr as *const *mut AnyObject)
    }
}

/// The player and its view controller while one is open, or null. Main thread only.
static PLAYER: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static CONTROLLER: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static VIDEO_OUTPUT: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
/// The app's web view while the player is open (it lives as long as the app; not owned here), and what
/// it and its parents looked like before they were made see-through, to put back on close.
static WEB_VIEW: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_WEB_OPAQUE: AtomicBool = AtomicBool::new(true);
static SAVED_WEB_BACKGROUND: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_SCROLL_BACKGROUND: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_ROOT_BACKGROUND: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static SAVED_UNDER_PAGE: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
/// The speed to play at (an `f32`'s bits). AVPlayer starts playing as soon as its rate is set above zero,
/// so the speed is kept here and applied when playback starts or, if it is playing, at once.
static DESIRED_RATE: AtomicU32 = AtomicU32::new(0x3F80_0000); // 1.0

/// Whether playback is wanted: set by play and pause, from the page or the lock screen, not by the system.
static WANTED: AtomicBool = AtomicBool::new(false);
/// Whether the video was playing as the app was left.
static PLAYING_AS_LEFT: AtomicBool = AtomicBool::new(false);
/// Whether audio-only playback has the lock screen and the car's controls (`yield_to_audio_only`).
static YIELDED: AtomicBool = AtomicBool::new(false);
/// Whether the player was taken off its view so that its sound could go on in the background.
static DETACHED_FOR_SOUND: AtomicBool = AtomicBool::new(false);
/// Whether the current item loops natively (Shorts).
static LOOPING: AtomicBool = AtomicBool::new(false);
/// When true (Shorts), lock screen exposes Previous/Next instead of ±10s skip.
static PREFER_TRACK_NAV: AtomicBool = AtomicBool::new(false);
static CAN_NEXT: AtomicBool = AtomicBool::new(true);
static CAN_PREV: AtomicBool = AtomicBool::new(true);
/// Remote command target registered with `MPRemoteCommandCenter` while the native player is open.
static REMOTE_TARGET: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static REMOTE_ENABLED: AtomicBool = AtomicBool::new(false);
/// Generation counter so stale artwork fetches never overwrite a newer video's lock-screen art.
static ARTWORK_GEN: AtomicU64 = AtomicU64::new(0);
/// Current lock-screen artwork (`MPMediaItemArtwork`, retained on main thread).
static NOW_PLAYING_ARTWORK: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());

#[derive(Default, Clone)]
struct NowPlayingMeta {
    title: String,
    artist: String,
    artwork_url: Option<String>,
    duration: f64,
    elapsed: f64,
    rate: f64,
    playing: bool,
    live: bool,
    last_published: Option<Instant>,
}

#[derive(Default, Clone)]
struct AudioSelectionRequest {
    language_code: Option<String>,
    label: Option<String>,
    pending: bool,
}

static NOW_PLAYING_META: OnceLock<Mutex<NowPlayingMeta>> = OnceLock::new();
static AUDIO_SELECTION: OnceLock<Mutex<AudioSelectionRequest>> = OnceLock::new();

fn now_playing_meta() -> &'static Mutex<NowPlayingMeta> {
    NOW_PLAYING_META.get_or_init(|| Mutex::new(NowPlayingMeta::default()))
}

fn audio_selection() -> &'static Mutex<AudioSelectionRequest> {
    AUDIO_SELECTION.get_or_init(|| Mutex::new(AudioSelectionRequest::default()))
}
/// How long the player is watched after the app went to the background: by then it floats in Picture in
/// Picture or its sound goes on, or iOS has paused it for having no one to show the picture to.
const BACKGROUND_WATCH_SECONDS: f64 = 4.0;
/// `FlowProblemFailed` and `FlowProblemRefused` in ios/FlowPlayback.h.
const PROBLEM_FAILED: c_int = 1;
const PROBLEM_REFUSED: c_int = 2;
/// With no more than this left in the buffer, a player whose requests failed has run dry.
const DRY_SECONDS: f64 = 1.0;

/// Setting up the first `AVPlayerViewController` and taking it down can keep the main thread longer
/// than a status call may wait.
const OPEN_CLOSE_TIMEOUT: Duration = Duration::from_secs(5);
const FORWARD_BUFFER_SECONDS: f64 = 30.0;

fn desired_rate() -> f32 {
    f32::from_bits(DESIRED_RATE.load(Ordering::Acquire))
}

fn default_true() -> bool {
    true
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
    #[serde(default)]
    artwork_url: Option<String>,
    #[serde(default)]
    audio_language: Option<String>,
    #[serde(default)]
    audio_label: Option<String>,
    #[serde(default)]
    looping: bool,
    #[serde(default)]
    prefer_track_nav: bool,
    #[serde(default = "default_true")]
    can_next: bool,
    #[serde(default = "default_true")]
    can_prev: bool,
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
    /// Playback was asked for last, and not a pause.
    wanted: bool,
    ready: bool,
    failed: bool,
    /// It failed because the server refused its media, which new links can mend.
    refused: bool,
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

/// Publishes full metadata, artwork, elapsed time, duration and rate to `MPNowPlayingInfoCenter`
/// so the iOS Lock Screen and Control Center keep showing the video even after `AVPlayer` is
/// detached from `AVPlayerViewController` for background audio. Main thread.
unsafe fn publish_now_playing_on_main(force: bool) {
    unsafe { publish_now_playing_at_on_main(force, None) };
}

unsafe fn publish_now_playing_at_on_main(force: bool, elapsed_override: Option<f64>) {
    let player = PLAYER.load(Ordering::Acquire);
    if player.is_null() || YIELDED.load(Ordering::Acquire) {
        return;
    }
    let meta = {
        let Ok(mut guard) = now_playing_meta().lock() else {
            return;
        };
        unsafe {
            let elapsed = elapsed_override.unwrap_or_else(|| {
                let time: CMTime = msg_send![player, currentTime];
                cm_seconds(time)
            });
            let control: isize = msg_send![player, timeControlStatus];
            let playing = control == 2;
            let rate: f32 = msg_send![player, rate];
            let item: *mut AnyObject = msg_send![player, currentItem];
            let (duration, live) = if !item.is_null() {
                let d: CMTime = msg_send![item, duration];
                (cm_seconds(d), d.flags & CM_TIME_INDEFINITE != 0)
            } else {
                (guard.duration, guard.live)
            };

            let state_changed = force
                || guard.playing != playing
                || guard.live != live
                || (guard.duration - duration).abs() > 0.5
                || (guard.rate - f64::from(rate)).abs() > 0.05
                || guard.last_published.is_none();
            let elapsed_drifted = guard
                .last_published
                .map(|at| {
                    let expected = if guard.playing {
                        guard.elapsed + at.elapsed().as_secs_f64() * guard.rate.max(0.0)
                    } else {
                        guard.elapsed
                    };
                    (elapsed - expected).abs() > 1.5
                })
                .unwrap_or(true);

            if !state_changed && !elapsed_drifted {
                return;
            }
            guard.duration = duration;
            guard.elapsed = elapsed;
            guard.rate = if playing {
                f64::from(rate).max(0.01)
            } else {
                0.0
            };
            guard.playing = playing;
            guard.live = live;
            guard.last_published = Some(Instant::now());
            guard.clone()
        }
    };

    unsafe {
        ensure_media_player_loaded();
        let info: *mut AnyObject = msg_send![class!(NSMutableDictionary), dictionary];
        if info.is_null() {
            return;
        }
        let k_title = mp_const(c"MPMediaItemPropertyTitle");
        let k_artist = mp_const(c"MPMediaItemPropertyArtist");
        let k_artwork = mp_const(c"MPMediaItemPropertyArtwork");
        let k_duration = mp_const(c"MPMediaItemPropertyPlaybackDuration");
        let k_elapsed = mp_const(c"MPNowPlayingInfoPropertyElapsedPlaybackTime");
        let k_rate = mp_const(c"MPNowPlayingInfoPropertyPlaybackRate");
        let k_default_rate = mp_const(c"MPNowPlayingInfoPropertyDefaultPlaybackRate");
        let k_is_live = mp_const(c"MPNowPlayingInfoPropertyIsLiveStream");

        let title = meta.title.trim();
        if !title.is_empty() {
            let val = ns_string(title);
            if !val.is_null() && !k_title.is_null() {
                let _: () = msg_send![info, setObject: val, forKey: k_title];
            }
        }
        let artist = meta.artist.trim();
        if !artist.is_empty() {
            let val = ns_string(artist);
            if !val.is_null() && !k_artist.is_null() {
                let _: () = msg_send![info, setObject: val, forKey: k_artist];
            }
        }
        let artwork = NOW_PLAYING_ARTWORK.load(Ordering::Acquire);
        if !artwork.is_null() && !k_artwork.is_null() {
            let _: () = msg_send![info, setObject: artwork, forKey: k_artwork];
        }
        if meta.live {
            let yes: *mut AnyObject = msg_send![class!(NSNumber), numberWithBool: Bool::YES];
            if !yes.is_null() && !k_is_live.is_null() {
                let _: () = msg_send![info, setObject: yes, forKey: k_is_live];
            }
        } else if meta.duration > 0.0 {
            let dur: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: meta.duration];
            if !dur.is_null() && !k_duration.is_null() {
                let _: () = msg_send![info, setObject: dur, forKey: k_duration];
            }
        }
        let elapsed_num: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: meta.elapsed];
        if !elapsed_num.is_null() && !k_elapsed.is_null() {
            let _: () = msg_send![info, setObject: elapsed_num, forKey: k_elapsed];
        }
        let rate_num: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: meta.rate];
        if !rate_num.is_null() && !k_rate.is_null() {
            let _: () = msg_send![info, setObject: rate_num, forKey: k_rate];
        }
        let default_rate_num: *mut AnyObject =
            msg_send![class!(NSNumber), numberWithDouble: f64::from(desired_rate())];
        if !default_rate_num.is_null() && !k_default_rate.is_null() {
            let _: () = msg_send![info, setObject: default_rate_num, forKey: k_default_rate];
        }

        if let Some(center_cls) = AnyClass::get(c"MPNowPlayingInfoCenter") {
            let center: *mut AnyObject = msg_send![center_cls, defaultCenter];
            if !center.is_null() {
                let _: () = msg_send![center, setNowPlayingInfo: info];
                // MPNowPlayingPlaybackState: Playing = 1, Paused = 2.
                let playback_state: usize = if meta.rate > 0.0 { 1 } else { 2 };
                let _: () = msg_send![center, setPlaybackState: playback_state];
            }
        }
    }
}

unsafe fn clear_now_playing_on_main() {
    ARTWORK_GEN.fetch_add(1, Ordering::AcqRel);
    drop(take(&NOW_PLAYING_ARTWORK));
    if let Ok(mut guard) = now_playing_meta().lock() {
        *guard = NowPlayingMeta::default();
    }
    unsafe {
        ensure_media_player_loaded();
        if let Some(center_cls) = AnyClass::get(c"MPNowPlayingInfoCenter") {
            let center: *mut AnyObject = msg_send![center_cls, defaultCenter];
            if !center.is_null() {
                let nil: *mut AnyObject = std::ptr::null_mut();
                let _: () = msg_send![center, setNowPlayingInfo: nil];
                // MPNowPlayingPlaybackStateStopped = 3.
                let _: () = msg_send![center, setPlaybackState: 3usize];
            }
        }
    }
}

fn fallback_youtube_artwork_url(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("https://i.ytimg.com/vi/")
        .or_else(|| url.strip_prefix("https://i.ytimg.com/vi_webp/"))?;
    let video_id = rest.split('/').next()?;
    if video_id.len() != 11 {
        return None;
    }
    let fallback = format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg");
    (fallback != url).then_some(fallback)
}

unsafe fn fetch_url_bytes(url: &str) -> Option<Vec<u8>> {
    unsafe {
        let ns_u = ns_string(url);
        if ns_u.is_null() {
            return None;
        }
        let ns_url: *mut AnyObject = msg_send![class!(NSURL), URLWithString: ns_u];
        if ns_url.is_null() {
            return None;
        }
        let data: *mut AnyObject = msg_send![class!(NSData), dataWithContentsOfURL: ns_url];
        if data.is_null() {
            return None;
        }
        let len: usize = msg_send![data, length];
        if len == 0 || len > 4 * 1024 * 1024 {
            return None;
        }
        let ptr: *const u8 = msg_send![data, bytes];
        if ptr.is_null() {
            return None;
        }
        Some(std::slice::from_raw_parts(ptr, len).to_vec())
    }
}

fn load_now_playing_artwork_async(url: Option<String>) {
    let generation = ARTWORK_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    let Some(url) = url.filter(|u| u.starts_with("http://") || u.starts_with("https://")) else {
        return;
    };
    std::thread::spawn(move || {
        let mut candidates = vec![url.clone()];
        if let Some(fallback) = fallback_youtube_artwork_url(&url) {
            candidates.push(fallback);
        }
        let mut loaded_bytes: Option<Vec<u8>> = None;
        for candidate in candidates {
            if let Some(bytes) = unsafe { fetch_url_bytes(&candidate) } {
                let valid = unsafe {
                    let data: *mut AnyObject = msg_send![
                        class!(NSData),
                        dataWithBytes: bytes.as_ptr(),
                        length: bytes.len()
                    ];
                    if data.is_null() {
                        false
                    } else {
                        let raw_image: *mut AnyObject =
                            msg_send![class!(UIImage), imageWithData: data];
                        !raw_image.is_null()
                    }
                };
                if valid {
                    loaded_bytes = Some(bytes);
                    break;
                }
            }
        }
        let Some(bytes) = loaded_bytes else {
            return;
        };

        run_on_main(move || unsafe {
            if ARTWORK_GEN.load(Ordering::Acquire) != generation {
                return;
            }
            if PLAYER.load(Ordering::Acquire).is_null() {
                return;
            }
            let data: *mut AnyObject =
                msg_send![class!(NSData), dataWithBytes: bytes.as_ptr(), length: bytes.len()];
            if data.is_null() {
                return;
            }
            let raw_image: *mut AnyObject = msg_send![class!(UIImage), imageWithData: data];
            let Some(image) = Retained::retain(raw_image) else {
                return;
            };
            let size: CGSize = msg_send![&*image, size];
            let img_for_block = image.clone();
            let handler = RcBlock::new(move |_requested: CGSize| -> *mut AnyObject {
                Retained::as_ptr(&img_for_block).cast_mut()
            });
            ensure_media_player_loaded();
            let Some(artwork_cls) = AnyClass::get(c"MPMediaItemArtwork") else {
                return;
            };
            let alloc: Allocated<AnyObject> = msg_send![artwork_cls, alloc];
            let artwork: Option<Retained<AnyObject>> =
                msg_send![alloc, initWithBoundsSize: size, requestHandler: &*handler];
            if let Some(artwork) = artwork {
                drop(take(&NOW_PLAYING_ARTWORK));
                NOW_PLAYING_ARTWORK.store(Retained::into_raw(artwork), Ordering::Release);
                publish_now_playing_on_main(true);
            }
        });
    });
}

extern "C-unwind" fn remote_play(_this: &AnyObject, _sel: Sel, _event: *mut AnyObject) -> isize {
    play_on_main();
    0
}

extern "C-unwind" fn remote_pause(_this: &AnyObject, _sel: Sel, _event: *mut AnyObject) -> isize {
    pause_on_main();
    0
}

extern "C-unwind" fn remote_toggle(_this: &AnyObject, _sel: Sel, _event: *mut AnyObject) -> isize {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        let rate: f32 = unsafe { msg_send![player, rate] };
        if rate > 0.0 {
            pause_on_main();
        } else {
            play_on_main();
        }
    }
    0
}

extern "C-unwind" fn remote_skip_forward(
    _this: &AnyObject,
    _sel: Sel,
    _event: *mut AnyObject,
) -> isize {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        let now = cm_seconds(unsafe { msg_send![player, currentTime] });
        seek_on_main(now + 10.0);
    }
    0
}

extern "C-unwind" fn remote_skip_backward(
    _this: &AnyObject,
    _sel: Sel,
    _event: *mut AnyObject,
) -> isize {
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        let now = cm_seconds(unsafe { msg_send![player, currentTime] });
        seek_on_main((now - 10.0).max(0.0));
    }
    0
}

extern "C-unwind" fn remote_seek(_this: &AnyObject, _sel: Sel, event: *mut AnyObject) -> isize {
    if !event.is_null() {
        let pos: f64 = unsafe { msg_send![event, positionTime] };
        if pos.is_finite() && pos >= 0.0 {
            seek_on_main(pos);
        }
    }
    0
}

extern "C-unwind" fn remote_next_track(
    _this: &AnyObject,
    _sel: Sel,
    _event: *mut AnyObject,
) -> isize {
    unsafe { flow_carplay_emit_remote_command(c"next".as_ptr()) };
    0
}

extern "C-unwind" fn remote_previous_track(
    _this: &AnyObject,
    _sel: Sel,
    _event: *mut AnyObject,
) -> isize {
    unsafe { flow_carplay_emit_remote_command(c"previous".as_ptr()) };
    0
}

fn remote_target_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowRemoteCommandTarget", class!(NSObject))
            .expect("FlowRemoteCommandTarget class registration");
        builder.add_method(
            sel!(flowRemotePlay:),
            remote_play as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemotePause:),
            remote_pause as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemoteToggle:),
            remote_toggle as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemoteSkipForward:),
            remote_skip_forward as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemoteSkipBackward:),
            remote_skip_backward as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemoteSeek:),
            remote_seek as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemoteNextTrack:),
            remote_next_track as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.add_method(
            sel!(flowRemotePreviousTrack:),
            remote_previous_track as extern "C-unwind" fn(_, _, _) -> isize,
        );
        builder.register()
    })
}

/// Audio-only playback takes over while a paused video stays on its page: the lock screen and the car
/// control the audio until that video plays again. Main thread.
pub fn yield_to_audio_only() {
    if PLAYER.load(Ordering::Acquire).is_null() {
        return;
    }
    pause_on_main();
    YIELDED.store(true, Ordering::Release);
    // SAFETY: on the main thread.
    unsafe { set_remote_commands_enabled(false) };
}

unsafe fn apply_remote_command_modes_on_main() {
    if !REMOTE_ENABLED.load(Ordering::Acquire) {
        return;
    }
    unsafe {
        ensure_media_player_loaded();
        let Some(center_cls) = AnyClass::get(c"MPRemoteCommandCenter") else {
            return;
        };
        let center: *mut AnyObject = msg_send![center_cls, sharedCommandCenter];
        if center.is_null() {
            return;
        }
        let fwd_cmd: *mut AnyObject = msg_send![center, skipForwardCommand];
        let back_cmd: *mut AnyObject = msg_send![center, skipBackwardCommand];
        let next_cmd: *mut AnyObject = msg_send![center, nextTrackCommand];
        let prev_cmd: *mut AnyObject = msg_send![center, previousTrackCommand];
        let prefer_track = PREFER_TRACK_NAV.load(Ordering::Acquire);
        let can_next = CAN_NEXT.load(Ordering::Acquire);
        let can_prev = CAN_PREV.load(Ordering::Acquire);

        if !fwd_cmd.is_null() {
            let _: () = msg_send![fwd_cmd, setEnabled: Bool::new(!prefer_track)];
        }
        if !back_cmd.is_null() {
            let _: () = msg_send![back_cmd, setEnabled: Bool::new(!prefer_track)];
        }
        if !next_cmd.is_null() {
            let _: () = msg_send![next_cmd, setEnabled: Bool::new(!prefer_track || can_next)];
        }
        if !prev_cmd.is_null() {
            let _: () = msg_send![prev_cmd, setEnabled: Bool::new(!prefer_track || can_prev)];
        }
    }
}

unsafe fn set_remote_commands_enabled(enabled: bool) {
    let was = REMOTE_ENABLED.swap(enabled, Ordering::AcqRel);
    if was == enabled {
        if enabled {
            unsafe { apply_remote_command_modes_on_main() };
        }
        return;
    }
    unsafe {
        ensure_media_player_loaded();
        let Some(center_cls) = AnyClass::get(c"MPRemoteCommandCenter") else {
            return;
        };
        let center: *mut AnyObject = msg_send![center_cls, sharedCommandCenter];
        if center.is_null() {
            return;
        }
        let mut target = REMOTE_TARGET.load(Ordering::Acquire);
        if target.is_null() {
            let alloc: Allocated<AnyObject> = msg_send![remote_target_class(), alloc];
            let created: Option<Retained<AnyObject>> = msg_send![alloc, init];
            let Some(created) = created else {
                REMOTE_ENABLED.store(false, Ordering::Release);
                return;
            };
            target = Retained::into_raw(created);
            REMOTE_TARGET.store(target, Ordering::Release);
        }

        let play_cmd: *mut AnyObject = msg_send![center, playCommand];
        let pause_cmd: *mut AnyObject = msg_send![center, pauseCommand];
        let toggle_cmd: *mut AnyObject = msg_send![center, togglePlayPauseCommand];
        let fwd_cmd: *mut AnyObject = msg_send![center, skipForwardCommand];
        let back_cmd: *mut AnyObject = msg_send![center, skipBackwardCommand];
        let seek_cmd: *mut AnyObject = msg_send![center, changePlaybackPositionCommand];
        let next_cmd: *mut AnyObject = msg_send![center, nextTrackCommand];
        let prev_cmd: *mut AnyObject = msg_send![center, previousTrackCommand];

        let pairs = [
            (play_cmd, sel!(flowRemotePlay:)),
            (pause_cmd, sel!(flowRemotePause:)),
            (toggle_cmd, sel!(flowRemoteToggle:)),
            (fwd_cmd, sel!(flowRemoteSkipForward:)),
            (back_cmd, sel!(flowRemoteSkipBackward:)),
            (seek_cmd, sel!(flowRemoteSeek:)),
            (next_cmd, sel!(flowRemoteNextTrack:)),
            (prev_cmd, sel!(flowRemotePreviousTrack:)),
        ];

        if enabled {
            let ten: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: 10.0_f64];
            let intervals: *mut AnyObject = msg_send![class!(NSArray), arrayWithObject: ten];
            if !fwd_cmd.is_null() && !intervals.is_null() {
                let _: () = msg_send![fwd_cmd, setPreferredIntervals: intervals];
            }
            if !back_cmd.is_null() && !intervals.is_null() {
                let _: () = msg_send![back_cmd, setPreferredIntervals: intervals];
            }
            for (cmd, action) in pairs {
                if !cmd.is_null() {
                    let _: () = msg_send![cmd, setEnabled: Bool::YES];
                    let _: () = msg_send![cmd, addTarget: target, action: action];
                }
            }
            apply_remote_command_modes_on_main();
        } else {
            for (cmd, _action) in pairs {
                if !cmd.is_null() {
                    let _: () = msg_send![cmd, removeTarget: target];
                    let _: () = msg_send![cmd, setEnabled: Bool::NO];
                }
            }
        }
    }
}

fn normalize_lang(raw: &str) -> String {
    raw.trim().replace('_', "-").to_lowercase()
}

fn base_lang(raw: &str) -> String {
    let norm = normalize_lang(raw);
    norm.split('-').next().unwrap_or("").to_string()
}

fn normalize_label(raw: &str) -> String {
    let lowered = raw.trim().to_lowercase();
    for suffix in [" (original)", " original", " (auto-dubbed)", " (dubbed)"] {
        if let Some(stripped) = lowered.strip_suffix(suffix) {
            return stripped.trim().to_string();
        }
    }
    lowered
}

/// Applies the requested HLS audible `AVMediaSelectionOption` on `player.currentItem`. Returns true
/// when the audible group was available (so a pending selection does not need to keep retrying).
/// Main thread.
unsafe fn apply_audio_selection_on_main(
    player: *mut AnyObject,
    language_code: Option<&str>,
    label: Option<&str>,
) -> bool {
    if player.is_null() {
        return false;
    }
    unsafe {
        let item: *mut AnyObject = msg_send![player, currentItem];
        if item.is_null() {
            return false;
        }
        let asset: *mut AnyObject = msg_send![item, asset];
        if asset.is_null() || AVMediaCharacteristicAudible.is_null() {
            return false;
        }
        // `mediaSelectionGroupForMediaCharacteristic:` synchronously blocks the calling thread
        // on network I/O when called before the HLS manifest's media-selection groups are loaded,
        // which freezes the iOS main thread and makes the whole app unresponsive. Only read the
        // group once AVFoundation reports `AVKeyValueStatusLoaded` (2); otherwise trigger an
        // async load and retry on the next poll tick.
        let key = ns_string("availableMediaCharacteristicsWithMediaSelectionOptions");
        if key.is_null() {
            return false;
        }
        let null_err: *mut *mut AnyObject = std::ptr::null_mut();
        let status: isize = msg_send![asset, statusOfValueForKey: key, error: null_err];
        if status == 0 {
            let keys: *mut AnyObject = msg_send![class!(NSArray), arrayWithObject: key];
            let nil_handler: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![asset, loadValuesAsynchronouslyForKeys: keys, completionHandler: nil_handler];
            return false;
        }
        if status == 3 || status == 4 {
            // AVKeyValueStatusFailed (3) / AVKeyValueStatusCancelled (4): stop retrying.
            return true;
        }
        if status != 2 {
            // AVKeyValueStatusLoading (1): wait for next poll tick without blocking.
            return false;
        }
        let group: *mut AnyObject =
            msg_send![asset, mediaSelectionGroupForMediaCharacteristic: AVMediaCharacteristicAudible];
        if group.is_null() {
            return false;
        }
        let options: *mut AnyObject = msg_send![group, options];
        if options.is_null() {
            return false;
        }
        let count: usize = msg_send![options, count];
        if count == 0 {
            return false;
        }

        let want_lang = language_code
            .map(normalize_lang)
            .filter(|s| !s.is_empty());
        let want_base = language_code.map(base_lang).filter(|s| !s.is_empty());
        let want_label_raw = label.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let want_label = label.map(normalize_label).filter(|s| !s.is_empty());
        if want_lang.is_none() && want_label.is_none() {
            return true;
        }

        let mut best_score = 0u32;
        let mut best_option: *mut AnyObject = std::ptr::null_mut();

        for i in 0..count {
            let option: *mut AnyObject = msg_send![options, objectAtIndex: i];
            if option.is_null() {
                continue;
            }
            let display_ns: *mut AnyObject = msg_send![option, displayName];
            let display = rust_string(display_ns);
            let display_raw = display.trim().to_lowercase();
            let display_norm = normalize_label(&display);

            let tag_ns: *mut AnyObject = msg_send![option, extendedLanguageTag];
            let mut tag = rust_string(tag_ns);
            if tag.is_empty() {
                let locale: *mut AnyObject = msg_send![option, locale];
                if !locale.is_null() {
                    let loc_id: *mut AnyObject = msg_send![locale, localeIdentifier];
                    tag = rust_string(loc_id);
                }
            }
            let tag_norm = normalize_lang(&tag);
            let tag_base = base_lang(&tag);

            let mut score = 0u32;
            if let Some(ref wl) = want_label_raw {
                if display_raw == *wl {
                    score = score.max(100);
                }
            }
            if let Some(ref wl) = want_label {
                if display_norm == *wl {
                    score = score.max(95);
                }
            }
            if let Some(ref lang) = want_lang {
                if !tag_norm.is_empty() && tag_norm == *lang {
                    score = score.max(90);
                }
            }
            if let Some(ref base) = want_base {
                if !tag_base.is_empty() && tag_base == *base {
                    score = score.max(75);
                }
            }
            if let Some(ref wl) = want_label {
                if !display_norm.is_empty()
                    && (display_norm.contains(wl.as_str()) || wl.contains(display_norm.as_str()))
                {
                    score = score.max(60);
                }
            }

            if score > best_score {
                best_score = score;
                best_option = option;
            }
        }

        if !best_option.is_null() {
            let _: () = msg_send![item, selectMediaOption: best_option, inMediaSelectionGroup: group];
            tracing::info!(
                best_score,
                count,
                ?language_code,
                ?label,
                "[native-player] selected HLS audio track"
            );
        } else {
            tracing::warn!(
                count,
                ?language_code,
                ?label,
                "[native-player] no matching HLS audio track option found"
            );
        }
        true
    }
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
    // SAFETY: on the main thread.
    if !unsafe { flow_playback_activate_session() }.as_bool() {
        tracing::warn!("[native-player] could not activate the audio session");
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

/// The primary visible web view among `view` and the views under it, or null.
///
/// Skips hidden, non-interactive, or 1x1 background job `WKWebView`s (BotGuard / n-sig in
/// `ios_chrome::open_hidden_webview`) so `AVPlayerViewController` is never attached behind a
/// short-lived hidden webview (which leaves the main webview opaque black and dangles `WEB_VIEW`
/// once the job closes).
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
            let hidden: Bool = msg_send![view, isHidden];
            let interactive: Bool = msg_send![view, isUserInteractionEnabled];
            let bounds: CGRect = msg_send![view, bounds];
            if !hidden.as_bool()
                && interactive.as_bool()
                && bounds.size.width >= 50.0
                && bounds.size.height >= 50.0
            {
                return view;
            }
            return std::ptr::null_mut();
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
        let _: () = msg_send![class!(CATransaction), begin];
        let _: () = msg_send![class!(CATransaction), setDisableActions: Bool::YES];
        let _: () = msg_send![view, setFrame: rect];
        let layer: *mut AnyObject = msg_send![view, layer];
        let _: () = msg_send![layer, setCornerRadius: frame.radius.max(0.0)];
        let _: () = msg_send![class!(CATransaction), commit];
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
        // iOS 15+: the colour WebKit paints under the page. Left alone it can fill a "transparent"
        // page with a solid colour, which hides the player behind it.
        let has_under_page: Bool =
            msg_send![web_view, respondsToSelector: sel!(setUnderPageBackgroundColor:)];
        if has_under_page.as_bool() {
            let under_page: *mut AnyObject = msg_send![web_view, underPageBackgroundColor];
            keep(&SAVED_UNDER_PAGE, under_page);
            let _: () = msg_send![web_view, setUnderPageBackgroundColor: clear];
        }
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
    let under_page = take(&SAVED_UNDER_PAGE);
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
        let has_under_page: Bool =
            msg_send![web_view, respondsToSelector: sel!(setUnderPageBackgroundColor:)];
        if has_under_page.as_bool() {
            let _: () = msg_send![web_view, setUnderPageBackgroundColor: ptr(&under_page)];
        }
    }
}

/// Takes down the player if there is one: out of the window, stopped, released, the web view opaque
/// again. Returns where it was, in seconds.
fn close_on_main() -> f64 {
    DETACHED_FOR_SOUND.store(false, Ordering::Release);
    LOOPING.store(false, Ordering::Release);
    PREFER_TRACK_NAV.store(false, Ordering::Release);
    CAN_NEXT.store(true, Ordering::Release);
    CAN_PREV.store(true, Ordering::Release);
    let yielded = YIELDED.swap(false, Ordering::AcqRel);
    if let Ok(mut sel) = audio_selection().lock() {
        *sel = AudioSelectionRequest::default();
    }
    let player = PLAYER.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let controller = CONTROLLER.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let video_output = VIDEO_OUTPUT.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let web_view = WEB_VIEW.swap(std::ptr::null_mut(), Ordering::AcqRel);
    let mut seconds = 0.0;
    // SAFETY: the pointers are the ones `open_on_main` made from its own references, so taking those
    // references back and dropping them balances them. Everything here runs on the main thread.
    unsafe {
        flow_playback_detach();
        if !player.is_null() {
            set_remote_commands_enabled(false);
            if !yielded {
                clear_now_playing_on_main();
            }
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
        if !video_output.is_null() {
            drop(Retained::from_raw(video_output));
        }
        if !player.is_null() {
            drop(Retained::from_raw(player));
        }
    }
    seconds
}

/// Gives a new item what every item of the player gets: how it sounds at other speeds, how far it
/// loads ahead, its Now Playing texts and the quality it is held to.
///
/// SAFETY: `item` must be a live `AVPlayerItem`. Main thread.
unsafe fn prepare_item(item: *mut AnyObject, title: &str, artist: &str, max_size: f64) {
    // SAFETY: per the contract.
    unsafe {
        // Spectral keeps the voice's pitch at any speed, as the page's own video does.
        let spectral: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"Spectral".as_ptr()];
        let _: () = msg_send![item, setAudioTimePitchAlgorithm: spectral];
        // AVPlayer would otherwise fetch most of a long video ahead; half a minute keeps seeks quick
        // without spending mobile data on what may never be watched.
        let _: () = msg_send![item, setPreferredForwardBufferDuration: FORWARD_BUFFER_SECONDS];
        set_now_playing_metadata(item, title, artist);
        cap_quality(item, max_size);
    }
}

/// Plays `url` from where the player is, in the same player: the picture stays in place, floats on in
/// Picture in Picture, and goes on playing if it should. For another quality or codec of the same video,
/// or for new links after the old ones were refused. `start` is where a player that failed should go on.
fn replace_on_main(url: &str, max_size: f64, start: Option<f64>) -> Result<(), String> {
    let player = PLAYER.load(Ordering::Acquire);
    if player.is_null() {
        return Err("the player is closed".to_string());
    }
    let c_url = CString::new(url).map_err(|_| "the address has a stray zero byte".to_string())?;
    let (title, artist) = now_playing_meta()
        .lock()
        .map(|meta| (meta.title.clone(), meta.artist.clone()))
        .unwrap_or_default();
    // SAFETY: `player` and the frame output are live while stored; main thread.
    unsafe {
        let text: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c_url.as_ptr()];
        let address: *mut AnyObject = msg_send![class!(NSURL), URLWithString: text];
        if address.is_null() {
            return Err("the address is not a valid URL".to_string());
        }
        let item: *mut AnyObject = msg_send![class!(AVPlayerItem), playerItemWithURL: address];
        if item.is_null() {
            return Err("AVPlayerItem could not be created".to_string());
        }
        let old: *mut AnyObject = msg_send![player, currentItem];
        let time: CMTime = msg_send![player, currentTime];
        let control: isize = msg_send![player, timeControlStatus];
        prepare_item(item, &title, &artist, max_size);
        // An output belongs to one item at a time.
        let output = VIDEO_OUTPUT.load(Ordering::Acquire);
        if !output.is_null() {
            if !old.is_null() {
                let _: () = msg_send![old, removeOutput: output];
            }
            let _: () = msg_send![item, addOutput: output];
        }
        let _: () = msg_send![player, replaceCurrentItemWithPlayerItem: item];
        let start = start.unwrap_or_else(|| cm_seconds(time));
        if start > 0.15 {
            // Exactly there: by default AVPlayer takes the nearest key frame, seconds before.
            let _: () = msg_send![
                player,
                seekToTime: cm_time(start),
                toleranceBefore: cm_time(0.0),
                toleranceAfter: cm_time(0.0)
            ];
        }
        if control != 0 || WANTED.load(Ordering::Acquire) {
            activate_playback();
            let _: () = msg_send![player, setRate: desired_rate()];
        }
    }
    // The new item starts on its default audio track, so a picked one is picked again once it loads.
    if let Ok(mut picked) = audio_selection().lock() {
        picked.pending = picked.language_code.is_some() || picked.label.is_some();
    }
    Ok(())
}

/// Puts a player for `url` behind the web view at `frame`, starting at `start` seconds, and plays it.
fn open_on_main(url: &str, start: f64, frame: &Frame, backdrop: [f64; 3], settings: &Settings) -> Result<(), String> {
    close_on_main();
    // Release any headless audio-only player or music remote-command targets before native video takes over.
    unsafe {
        flow_carplay_audio_close();
        flow_carplay_release_remote_commands();
    }
    // Configure AVAudioSession (Playback + MoviePlayback) BEFORE creating/attaching
    // AVPlayerViewController so AVKit sees a PiP-eligible audio session on viewDidAppear.
    activate_playback();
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
        // We manage MPNowPlayingInfoCenter and MPRemoteCommandCenter directly so detaching the
        // player from AVPlayerViewController when the screen locks never wipes the lock-screen widget.
        let updates_np: Bool =
            msg_send![controller, respondsToSelector: sel!(setUpdatesNowPlayingInfoCenter:)];
        if updates_np.as_bool() {
            let _: () = msg_send![controller, setUpdatesNowPlayingInfoCenter: Bool::NO];
        }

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
        flow_playback_attach(controller);
        flow_playback_set_pip_callbacks(on_pip_will_start, on_pip_failed);

        let item: *mut AnyObject = msg_send![player, currentItem];
        prepare_item(item, &settings.title, &settings.artist, settings.max_size);

        // Attach an AVPlayerItemVideoOutput so Ambient Mode can sample live frames from AVPlayer.
        let mut raw_output: *mut AnyObject = std::ptr::null_mut();
        if let Some(vo_cls) = AnyClass::get(c"AVPlayerItemVideoOutput") {
            let fmt_num: *mut AnyObject =
                msg_send![class!(NSNumber), numberWithUnsignedInt: K_CV_PIXEL_FORMAT_TYPE_32BGRA];
            let attrs: *mut AnyObject = msg_send![
                class!(NSDictionary),
                dictionaryWithObject: fmt_num,
                forKey: kCVPixelBufferPixelFormatTypeKey
            ];
            let alloc: Allocated<AnyObject> = msg_send![vo_cls, alloc];
            let created: Option<Retained<AnyObject>> =
                msg_send![alloc, initWithPixelBufferAttributes: attrs];
            if let Some(vo) = created {
                let _: () = msg_send![item, addOutput: &*vo];
                raw_output = Retained::into_raw(vo);
            }
        }

        DESIRED_RATE.store((settings.rate.clamp(0.25, 4.0) as f32).to_bits(), Ordering::Release);
        LOOPING.store(settings.looping, Ordering::Release);
        PREFER_TRACK_NAV.store(settings.prefer_track_nav, Ordering::Release);
        CAN_NEXT.store(settings.can_next, Ordering::Release);
        CAN_PREV.store(settings.can_prev, Ordering::Release);
        flow_playback_set_loop(Bool::new(settings.looping), desired_rate());
        let _: () = msg_send![player, setVolume: settings.volume.clamp(0.0, 1.0) as f32];
        let _: () = msg_send![player, setMuted: Bool::new(settings.muted)];
        if start > 0.15 {
            // Exactly there: the sound or the page was at this second just now.
            let zero = cm_time(0.0);
            let _: () = msg_send![player, seekToTime: cm_time(start), toleranceBefore: zero, toleranceAfter: zero];
        }
        WANTED.store(settings.autoplay, Ordering::Release);
        if settings.autoplay {
            activate_playback();
            let _: () = msg_send![player, setRate: desired_rate()];
        }

        PLAYER.store(player, Ordering::Release);
        CONTROLLER.store(controller, Ordering::Release);
        VIDEO_OUTPUT.store(raw_output, Ordering::Release);
        WEB_VIEW.store(web_view, Ordering::Release);

        if let Ok(mut meta) = now_playing_meta().lock() {
            *meta = NowPlayingMeta {
                title: settings.title.clone(),
                artist: settings.artist.clone(),
                artwork_url: settings.artwork_url.clone(),
                ..NowPlayingMeta::default()
            };
        }
        drop(take(&NOW_PLAYING_ARTWORK));
        set_remote_commands_enabled(true);
        publish_now_playing_on_main(true);
        load_now_playing_artwork_async(settings.artwork_url.clone());

        if settings.audio_language.is_some() || settings.audio_label.is_some() {
            // Defer audio-track selection until the HLS asset finishes loading asynchronously so
            // `open_on_main` never stalls the UIKit main thread.
            if let Ok(mut req) = audio_selection().lock() {
                *req = AudioSelectionRequest {
                    language_code: settings.audio_language.clone(),
                    label: settings.audio_label.clone(),
                    pending: true,
                };
            }
        }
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
            wanted: WANTED.load(Ordering::Acquire),
            ready: false,
            failed: false,
            refused: false,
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
        state.ended = !LOOPING.load(Ordering::Acquire)
            && state.duration > 0.0
            && time >= state.duration - 0.15
            && control == 0;
        // An item whose segments are refused or gone stays "ready": the player just stops, as if paused.
        let mut reason = [0; 400];
        let problem = flow_playback_problem(item, reason.as_mut_ptr(), reason.len());
        let refused_stop = problem & PROBLEM_REFUSED != 0
            && control == 0
            && WANTED.load(Ordering::Acquire);
        let ran_dry = problem != 0
            && control == 0
            && WANTED.load(Ordering::Acquire)
            && state.buffered_end - time < DRY_SECONDS;
        state.refused = problem & PROBLEM_REFUSED != 0;
        state.failed = !state.ended
            && (item_status == 2 || problem & PROBLEM_FAILED != 0 || refused_stop || ran_dry);
        if state.failed {
            state.error = CStr::from_ptr(reason.as_ptr()).to_string_lossy().into_owned();
        }
        if state.ready {
            let pending_audio = audio_selection()
                .lock()
                .ok()
                .filter(|req| req.pending)
                .map(|req| (req.language_code.clone(), req.label.clone()));
            if let Some((lang, label)) = pending_audio {
                let applied =
                    apply_audio_selection_on_main(player, lang.as_deref(), label.as_deref());
                if applied {
                    if let Ok(mut req) = audio_selection().lock() {
                        req.pending = false;
                    }
                }
            }
            publish_now_playing_on_main(false);
        }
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

/// The app went to the background (ios_chrome.rs tells). Picture in Picture keeps a playing video going,
/// and without it (the screen locked, or the system did not float it) the sound goes on by itself
/// (`flow_playback_attach`). Where iOS pauses the player all the same, it is taken off its view and played
/// on, as in YouTube's app. Main thread.
pub(crate) fn keep_sound_in_background() {
    if PLAYING_AS_LEFT.load(Ordering::Acquire) {
        // SAFETY: on the main thread; the step lives as long as the program.
        unsafe { flow_playback_while_leaving(BACKGROUND_WATCH_SECONDS, play_on_without_picture) };
    }
}

/// Plays a player on that iOS paused in the background; true once there is nothing left to watch for.
extern "C" fn play_on_without_picture() -> Bool {
    let player = PLAYER.load(Ordering::Acquire);
    let controller = CONTROLLER.load(Ordering::Acquire);
    // A pause from the lock screen is the person's.
    if player.is_null() || controller.is_null() || !WANTED.load(Ordering::Acquire) {
        return Bool::YES;
    }
    // SAFETY: both live while stored; main thread.
    unsafe {
        let application: *mut AnyObject = msg_send![class!(UIApplication), sharedApplication];
        let state: isize = msg_send![application, applicationState];
        // 2 is UIApplicationStateBackground.
        if state != 2 || flow_playback_floats().as_bool() {
            return Bool::YES;
        }
        let rate: f32 = msg_send![player, rate];
        if rate != 0.0 {
            return Bool::NO;
        }
        let nothing: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![controller, setPlayer: nothing];
        DETACHED_FOR_SOUND.store(true, Ordering::Release);
        activate_playback();
        let _: () = msg_send![player, setRate: desired_rate()];
        publish_now_playing_on_main(true);
        tracing::info!("[native-player] playing on without the picture");
    }
    Bool::YES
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

/// A Picture in Picture window opening late needs the player back on its view controller.
extern "C" fn on_pip_will_start() {
    bring_picture_back();
}

/// Picture in Picture failed to start while the app was in the background: fall back to detaching
/// the player for background audio if iOS pauses (or has already paused) it.
extern "C" fn on_pip_failed() {
    if !WANTED.load(Ordering::Acquire) || !PLAYING_AS_LEFT.load(Ordering::Acquire) {
        return;
    }
    // SAFETY: UIKit call on the main thread.
    let state: isize = unsafe {
        let application: *mut AnyObject = msg_send![class!(UIApplication), sharedApplication];
        msg_send![application, applicationState]
    };
    // 2 is UIApplicationStateBackground. A foreground PiP button failure keeps the picture attached.
    if state == 2 {
        // SAFETY: on the main thread; the step lives as long as the program.
        unsafe { flow_playback_while_leaving(BACKGROUND_WATCH_SECONDS, play_on_without_picture) };
    }
}

/// The app was left and is in front again (ios_chrome.rs tells): a video that floated meanwhile goes back into
/// its place. Main thread.
pub(crate) fn return_from_pip() {
    // SAFETY: on the main thread.
    unsafe { flow_playback_return_from_pip() };
}

/// Plays at the wanted speed.
fn play_on_main() {
    WANTED.store(true, Ordering::Release);
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        if YIELDED.swap(false, Ordering::AcqRel) {
            // SAFETY: on the main thread.
            unsafe {
                flow_carplay_audio_close();
                set_remote_commands_enabled(true);
            }
        }
        activate_playback();
        // SAFETY: live while stored; main thread.
        unsafe {
            let _: () = msg_send![player, setRate: desired_rate()];
            publish_now_playing_on_main(true);
        }
    }
}

fn pause_on_main() {
    WANTED.store(false, Ordering::Release);
    // SAFETY: on the main thread.
    unsafe { flow_playback_forget_interruption() };
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        // SAFETY: live while stored; main thread.
        unsafe {
            let _: () = msg_send![player, pause];
            publish_now_playing_on_main(true);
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
            publish_now_playing_at_on_main(true, Some(seconds.max(0.0)));
        }
    }
}

/// Sets the wanted speed, and applies it at once if the player is going.
fn set_rate_on_main(rate: f64) {
    DESIRED_RATE.store((rate.clamp(0.25, 4.0) as f32).to_bits(), Ordering::Release);
    unsafe {
        flow_playback_set_loop(Bool::new(LOOPING.load(Ordering::Acquire)), desired_rate());
    }
    let player = PLAYER.load(Ordering::Acquire);
    if !player.is_null() {
        // SAFETY: live while stored; main thread.
        unsafe {
            let current: f32 = msg_send![player, rate];
            if current != 0.0 {
                let _: () = msg_send![player, setRate: desired_rate()];
                publish_now_playing_on_main(true);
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
    url: String,
    start: f64,
    frame: Frame,
    backdrop: [f64; 3],
    settings: Settings,
) -> Result<(), String> {
    on_main_thread(OPEN_CLOSE_TIMEOUT, move || {
        open_on_main(&url, start, &frame, backdrop, &settings)
    })?
}

/// Switches the playing video to another playlist of it at the same moment, or at `start` (`max_size` as
/// in `native_player_set_max_size`).
#[tauri::command]
pub async fn native_player_replace(
    url: String,
    max_size: f64,
    start: Option<f64>,
) -> Result<(), String> {
    on_main_thread(OPEN_CLOSE_TIMEOUT, move || replace_on_main(&url, max_size, start))?
}

/// Floats the video in Picture in Picture, or brings it back. False when this device or video can't.
#[tauri::command]
pub async fn native_player_toggle_pip() -> Result<bool, String> {
    on_main_thread(OPEN_CLOSE_TIMEOUT, || {
        // SAFETY: on the main thread.
        unsafe {
            // iOS floats only the video of a playing session.
            let _ = flow_playback_activate_session();
            flow_playback_toggle_pip().as_bool()
        }
    })
}

/// Moves the native player to where the page's player now is.
#[tauri::command]
pub fn native_player_set_frame(frame: Frame) {
    run_on_main(move || {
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
    });
}

/// Closes the native player and returns where it had got to, in seconds.
#[tauri::command]
pub async fn native_player_close() -> Result<f64, String> {
    on_main_thread(OPEN_CLOSE_TIMEOUT, close_on_main)
}

/// How the native player is doing in full, or none when it is closed.
#[tauri::command]
pub async fn native_player_state() -> Result<Option<PlayerState>, String> {
    on_main_thread(Duration::from_millis(500), state_on_main)
}

#[tauri::command]
pub fn native_player_play() {
    run_on_main(play_on_main);
}

#[tauri::command]
pub fn native_player_pause() {
    run_on_main(pause_on_main);
}

/// Releases the native video player's Lock Screen / `MPRemoteCommandCenter` targets when WebKit
/// music playback claims Now Playing, so lingering 10s video skip commands cannot override track
/// skip buttons.
#[tauri::command]
pub fn native_player_yield_remote() {
    run_on_main(yield_to_audio_only);
}

#[tauri::command]
pub fn native_player_seek(seconds: f64) {
    run_on_main(move || seek_on_main(seconds));
}

#[tauri::command]
pub fn native_player_set_rate(rate: f64) {
    run_on_main(move || set_rate_on_main(rate));
}

/// Changes the largest quality the native player may pick (see `cap_quality`).
#[tauri::command]
pub fn native_player_set_max_size(size: f64) {
    run_on_main(move || {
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
    });
}

/// Switches the active HLS audio track on `AVPlayer` (or remembers it until the item finishes
/// loading its media selection group).
#[tauri::command]
pub fn native_player_select_audio_track(
    language_code: Option<String>,
    label: Option<String>,
) {
    run_on_main(move || {
        let player = PLAYER.load(Ordering::Acquire);
        let applied = if !player.is_null() {
            unsafe {
                apply_audio_selection_on_main(player, language_code.as_deref(), label.as_deref())
            }
        } else {
            false
        };
        if let Ok(mut req) = audio_selection().lock() {
            *req = AudioSelectionRequest {
                language_code,
                label,
                pending: !applied,
            };
        }
    });
}

/// How the picture fills the player: "fit" shows all of it, "zoom" crops it to fill, "fill" stretches it.
#[tauri::command]
pub fn native_player_set_fit(fit: String) {
    // These are the values of AVFoundation's `AVLayerVideoGravity` constants.
    let gravity = match fit.as_str() {
        "zoom" => c"AVLayerVideoGravityResizeAspectFill",
        "fill" => c"AVLayerVideoGravityResize",
        _ => c"AVLayerVideoGravityResizeAspect",
    };
    run_on_main(move || {
        let controller = CONTROLLER.load(Ordering::Acquire);
        if controller.is_null() {
            return;
        }
        // SAFETY: live while stored; main thread.
        unsafe {
            let value: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: gravity.as_ptr()];
            let _: () = msg_send![controller, setVideoGravity: value];
        }
    });
}

#[tauri::command]
pub fn native_player_set_volume(volume: f64, muted: bool) {
    run_on_main(move || set_volume_on_main(volume, muted));
}

/// Updates Now Playing metadata (title, artist, artwork) while the native player is open — e.g.
/// when a Short's full details finish resolving after playback has already started.
#[tauri::command]
pub fn native_player_update_metadata(
    title: String,
    artist: String,
    artwork_url: Option<String>,
) {
    run_on_main(move || {
        let player = PLAYER.load(Ordering::Acquire);
        if player.is_null() {
            return;
        }
        let artwork_changed = if let Ok(mut meta) = now_playing_meta().lock() {
            let changed = artwork_url.is_some() && meta.artwork_url != artwork_url;
            if !title.trim().is_empty() {
                meta.title = title.clone();
            }
            if !artist.trim().is_empty() {
                meta.artist = artist.clone();
            }
            if changed {
                meta.artwork_url = artwork_url.clone();
            }
            changed
        } else {
            false
        };
        // SAFETY: `player` is live while stored; main thread.
        unsafe {
            let item: *mut AnyObject = msg_send![player, currentItem];
            if !item.is_null() {
                set_now_playing_metadata(item, &title, &artist);
            }
            publish_now_playing_on_main(true);
        }
        if artwork_changed {
            load_now_playing_artwork_async(artwork_url);
        }
    });
}

/// Updates whether the lock screen's Previous / Next controls are enabled (Shorts feed bounds).
#[tauri::command]
pub fn native_player_set_navigation(can_next: bool, can_prev: bool) {
    run_on_main(move || {
        CAN_NEXT.store(can_next, Ordering::Release);
        CAN_PREV.store(can_prev, Ordering::Release);
        unsafe { apply_remote_command_modes_on_main() };
    });
}

/// Enables or disables native looping on the active item (Shorts loop mode in PiP / background).
#[tauri::command]
pub fn native_player_set_loop(looping: bool) {
    run_on_main(move || {
        LOOPING.store(looping, Ordering::Release);
        unsafe { flow_playback_set_loop(Bool::new(looping), desired_rate()) };
    });
}

/// Samples the current video frame from `AVPlayerItemVideoOutput` downsampled to `width x height`
/// RGBA bytes for Ambient Mode. Returns `None` if no frame is available yet.
#[tauri::command]
pub async fn native_player_sample_frame(
    width: u32,
    height: u32,
) -> Result<Option<Vec<u8>>, String> {
    let dst_w = (width as usize).clamp(1, 160);
    let dst_h = (height as usize).clamp(1, 90);
    on_main_thread(Duration::from_secs(2), move || unsafe {
        let player = PLAYER.load(Ordering::Acquire);
        let output = VIDEO_OUTPUT.load(Ordering::Acquire);
        if player.is_null() || output.is_null() {
            return None;
        }
        let time: CMTime = msg_send![player, currentTime];
        let null_time: *mut c_void = std::ptr::null_mut();
        let pixel_buf: *mut c_void = msg_send![
            output,
            copyPixelBufferForItemTime: time,
            itemTimeForDisplay: null_time
        ];
        if pixel_buf.is_null() {
            return None;
        }
        let lock_res = CVPixelBufferLockBaseAddress(pixel_buf, K_CV_PIXEL_BUFFER_LOCK_READ_ONLY);
        if lock_res != 0 {
            CFRelease(pixel_buf);
            return None;
        }
        let src_w = CVPixelBufferGetWidth(pixel_buf);
        let src_h = CVPixelBufferGetHeight(pixel_buf);
        let bytes_per_row = CVPixelBufferGetBytesPerRow(pixel_buf);
        let base = CVPixelBufferGetBaseAddress(pixel_buf);
        let mut rgba = None;
        if !base.is_null() && src_w > 0 && src_h > 0 && bytes_per_row >= src_w * 4 {
            let mut out = vec![0u8; dst_w * dst_h * 4];
            for y in 0..dst_h {
                let sy = (y * src_h) / dst_h;
                let row = base.add(sy * bytes_per_row);
                for x in 0..dst_w {
                    let sx = (x * src_w) / dst_w;
                    let px = row.add(sx * 4);
                    let di = (y * dst_w + x) * 4;
                    // BGRA -> RGBA
                    out[di] = *px.add(2);
                    out[di + 1] = *px.add(1);
                    out[di + 2] = *px;
                    out[di + 3] = 255;
                }
            }
            rgba = Some(out);
        }
        CVPixelBufferUnlockBaseAddress(pixel_buf, K_CV_PIXEL_BUFFER_LOCK_READ_ONLY);
        CFRelease(pixel_buf);
        rgba
    })
}

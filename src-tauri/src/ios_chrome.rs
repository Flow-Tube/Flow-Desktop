//! The iPad's home indicator, the white bar at the bottom edge. A web view cannot ask for it to
//! hide and Tauri does not expose the view controller's preference, so this answers
//! `prefersHomeIndicatorAutoHidden` for the window's root view controller itself. iPadOS then
//! fades the bar after a few idle seconds; a swipe up from the edge still goes home.
//!
//! The status bar leaves with it (see `set_status_bar_hidden`).
//!
//! Also here: the screen brightness and system volume the fullscreen swipe gestures move, as on
//! Android (left side brightness, right side volume). A web view can set neither: iOS ignores
//! `HTMLMediaElement.volume`, and there is no brightness API. Brightness is `UIScreen`'s and is put
//! back when fullscreen ends. Volume goes through the slider inside an `MPVolumeView`, which is the
//! only public way to move the system volume; the view is in the window only while a swipe is
//! under way, because while it is there the system's own volume pop-up is suppressed.
//!
//! And the app leaving the foreground: Picture in Picture can only be started while the app is still in
//! front, so the page is told the moment the app is about to resign, whether it then really left, and
//! when it is back (`register_auto_pip`).
//!
//! And the audio session: WebKit offers Picture in Picture for a web view's video only while the app's
//! session category is `playback`, and nothing else in the app sets it (`configure_audio_session`).
//!
//! Only compiled for iOS, and only from src-tauri/src/ (see ios-immersive.py).

use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU64, Ordering};
use std::sync::{Once, OnceLock};
use std::time::Duration;

use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, ffi, msg_send, sel};
use tauri::{AppHandle, Manager};

/// What the controller answers. Written on the main thread, read by UIKit on the main thread.
static HIDE: AtomicBool = AtomicBool::new(false);
/// Whether the controller's class already answers from `HIDE`.
static ANSWERING: AtomicBool = AtomicBool::new(false);
/// Whether the bottom-edge swipe is held back while a video plays, so that its first try reaches the page
/// and can start Picture in Picture (see `set_pip_swipe_armed`).
static DEFER_BOTTOM_EDGE: AtomicBool = AtomicBool::new(false);

// `MPVolumeView` lives in MediaPlayer, and `AVAudioSession` in AVFoundation; nothing else here pulls
// either in, and a class that is not loaded cannot be found by name.
#[link(name = "MediaPlayer", kind = "framework")]
#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {}

/// The brightness the screen had before a swipe changed it, as `f64` bits, if one did.
static SAVED_BRIGHTNESS: AtomicU64 = AtomicU64::new(0);
static HAS_SAVED_BRIGHTNESS: AtomicBool = AtomicBool::new(false);
/// The `MPVolumeView` that is in the window for the length of a swipe, or null.
static VOLUME_VIEW: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());

extern "C-unwind" fn prefers_home_indicator_auto_hidden(
    _controller: *mut AnyObject,
    _selector: Sel,
) -> Bool {
    if HIDE.load(Ordering::Relaxed) {
        Bool::YES
    } else {
        Bool::NO
    }
}

extern "C-unwind" fn prefers_status_bar_hidden(
    _controller: *mut AnyObject,
    _selector: Sel,
) -> Bool {
    if HIDE.load(Ordering::Relaxed) {
        Bool::YES
    } else {
        Bool::NO
    }
}

/// `UIStatusBarAnimationFade` (1): smooth fade when fullscreen hides or restores the status bar.
extern "C-unwind" fn preferred_status_bar_update_animation(
    _controller: *mut AnyObject,
    _selector: Sel,
) -> isize {
    1
}

/// `UIRectEdgeBottom`: the edge whose system swipe (home, app switcher) should need a second try.
const UI_RECT_EDGE_BOTTOM: usize = 1 << 2;

/// While fullscreen video plays, a first swipe up from the bottom edge only brings the home
/// indicator back and a second one goes home. Without this the seek bar, which sits near that edge,
/// is easy to lose to an accidental home or multitasking swipe mid-drag.
extern "C-unwind" fn preferred_screen_edges_deferring_system_gestures(
    _controller: *mut AnyObject,
    _selector: Sel,
) -> usize {
    if HIDE.load(Ordering::Relaxed) || DEFER_BOTTOM_EDGE.load(Ordering::Relaxed) {
        UI_RECT_EDGE_BOTTOM
    } else {
        0
    }
}

/// The window's root view controller, or null before there is one. Main thread only.
pub(crate) fn root_view_controller() -> *mut AnyObject {
    // SAFETY: UIKit calls on the main thread. A message to nil returns nil, so a missing
    // application or window falls through to a null result.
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

/// Makes the controller's class answer `prefersHomeIndicatorAutoHidden` from `HIDE`.
fn answer_from_hide(controller: &AnyObject) {
    if ANSWERING.swap(true, Ordering::AcqRel) {
        return;
    }
    // SAFETY: replaces two methods on the class of an object that exists. The new methods have
    // the `BOOL (id, SEL)` and `NSUInteger (id, SEL)` shapes UIKit calls them with, and they only
    // read an atomic.
    unsafe {
        let _ = ffi::class_replaceMethod(
            std::ptr::from_ref::<AnyClass>(controller.class()).cast_mut().cast(),
            sel!(prefersHomeIndicatorAutoHidden),
            std::mem::transmute::<
                extern "C-unwind" fn(*mut AnyObject, Sel) -> Bool,
                objc2::runtime::Imp,
            >(prefers_home_indicator_auto_hidden),
            c"B@:".as_ptr(),
        );
        let _ = ffi::class_replaceMethod(
            std::ptr::from_ref::<AnyClass>(controller.class()).cast_mut().cast(),
            sel!(prefersStatusBarHidden),
            std::mem::transmute::<
                extern "C-unwind" fn(*mut AnyObject, Sel) -> Bool,
                objc2::runtime::Imp,
            >(prefers_status_bar_hidden),
            c"B@:".as_ptr(),
        );
        let _ = ffi::class_replaceMethod(
            std::ptr::from_ref::<AnyClass>(controller.class()).cast_mut().cast(),
            sel!(preferredStatusBarUpdateAnimation),
            std::mem::transmute::<
                extern "C-unwind" fn(*mut AnyObject, Sel) -> isize,
                objc2::runtime::Imp,
            >(preferred_status_bar_update_animation),
            c"q@:".as_ptr(),
        );
        let _ = ffi::class_replaceMethod(
            std::ptr::from_ref::<AnyClass>(controller.class()).cast_mut().cast(),
            sel!(preferredScreenEdgesDeferringSystemGestures),
            std::mem::transmute::<
                extern "C-unwind" fn(*mut AnyObject, Sel) -> usize,
                objc2::runtime::Imp,
            >(preferred_screen_edges_deferring_system_gestures),
            c"Q@:".as_ptr(),
        );
    }
}
/// Updates the root view controller's status bar visibility. Modern iOS (iOS 13+, especially
/// devices with a notch or Dynamic Island) ignores `UIApplication.setStatusBarHidden` and queries
/// `prefersStatusBarHidden` on the view controller instead.
fn set_status_bar_hidden(_hidden: bool) {
    // Handled via `prefersStatusBarHidden` + `setNeedsStatusBarAppearanceUpdate` in `apply`.
}

/// The main screen, or null.
fn main_screen() -> *mut AnyObject {
    // SAFETY: a UIKit call on the main thread (every caller runs there).
    unsafe { msg_send![class!(UIScreen), mainScreen] }
}

/// The screen brightness from 0 to 1, or -1 when there is no screen.
fn brightness() -> f64 {
    let screen = main_screen();
    if screen.is_null() {
        return -1.0;
    }
    // SAFETY: `screen` is a live UIScreen.
    unsafe { msg_send![screen, brightness] }
}

/// Writes the brightness without touching the saved original.
fn write_brightness(value: f64) {
    let screen = main_screen();
    if screen.is_null() {
        return;
    }
    // SAFETY: `screen` is a live UIScreen; brightness is clamped to the range it accepts.
    unsafe {
        let _: () = msg_send![screen, setBrightness: value.clamp(0.0, 1.0)];
    }
}

fn set_brightness(value: f64) {
    // Remember what the screen was set to before the first swipe, to put it back afterwards.
    if !HAS_SAVED_BRIGHTNESS.swap(true, Ordering::AcqRel) {
        SAVED_BRIGHTNESS.store(brightness().to_bits(), Ordering::Relaxed);
    }
    write_brightness(value);
}

/// Puts the brightness back to what it was before the first swipe, once fullscreen is over.
fn restore_brightness() {
    if HAS_SAVED_BRIGHTNESS.swap(false, Ordering::AcqRel) {
        let saved = f64::from_bits(SAVED_BRIGHTNESS.load(Ordering::Relaxed));
        if saved >= 0.0 {
            write_brightness(saved);
        }
    }
}

/// Adds a zero-size `MPVolumeView` to the window if there is not one already.
fn attach_volume_view() {
    if !VOLUME_VIEW.load(Ordering::Acquire).is_null() {
        return;
    }
    // SAFETY: UIKit calls on the main thread. `init` gives a zero frame, which is all this needs.
    // The view is kept alive by one reference that is turned into a raw pointer here and given
    // back in `detach_volume_view`.
    unsafe {
        let Some(controller) = root_view_controller().as_ref() else {
            return;
        };
        let allocated: Allocated<AnyObject> = msg_send![class!(MPVolumeView), alloc];
        let created: Option<Retained<AnyObject>> = msg_send![allocated, init];
        let Some(view) = created else {
            return;
        };
        let view = Retained::into_raw(view);
        // A zero-size view still lets its slider's thumb draw at the corner (a white dot), so it is
        // clipped to its empty bounds and made all but transparent. It must stay in the window and
        // not be hidden, or iOS shows its own volume pop-up over ours.
        let _: () = msg_send![view, setClipsToBounds: Bool::YES];
        let _: () = msg_send![view, setAlpha: 0.01_f64];
        let parent: *mut AnyObject = msg_send![controller, view];
        let _: () = msg_send![parent, addSubview: view];
        let _: () = msg_send![view, layoutIfNeeded];
        VOLUME_VIEW.store(view, Ordering::Release);
    }
}

fn detach_volume_view() {
    let view = VOLUME_VIEW.swap(std::ptr::null_mut(), Ordering::AcqRel);
    if view.is_null() {
        return;
    }
    // SAFETY: `view` is the pointer `attach_volume_view` made from its own reference, so taking
    // that reference back and dropping it after the view leaves the window balances it.
    unsafe {
        let _: () = msg_send![view, removeFromSuperview];
        drop(Retained::from_raw(view));
    }
}

/// The slider inside the volume view, or null before it has appeared.
fn volume_slider() -> *mut AnyObject {
    let view = VOLUME_VIEW.load(Ordering::Acquire);
    if view.is_null() {
        return std::ptr::null_mut();
    }
    // SAFETY: `view` is live while it is stored; `subviews` is an NSArray of views.
    unsafe {
        let subviews: *mut AnyObject = msg_send![view, subviews];
        let count: usize = msg_send![subviews, count];
        for index in 0..count {
            let subview: *mut AnyObject = msg_send![subviews, objectAtIndex: index];
            let is_slider: Bool = msg_send![subview, isKindOfClass: class!(UISlider)];
            if is_slider.as_bool() {
                return subview;
            }
        }
    }
    std::ptr::null_mut()
}

/// The system volume from 0 to 1, or -1 while the slider is not there yet.
fn system_volume() -> f64 {
    let slider = volume_slider();
    if slider.is_null() {
        return -1.0;
    }
    // SAFETY: `slider` is a live UISlider.
    let value: f32 = unsafe { msg_send![slider, value] };
    f64::from(value)
}

fn set_system_volume_level(value: f64) {
    let slider = volume_slider();
    if slider.is_null() {
        return;
    }
    // SAFETY: `slider` is a live UISlider; the value is clamped to its range.
    unsafe {
        let _: () = msg_send![slider, setValue: value.clamp(0.0, 1.0) as f32];
    }
}

fn apply(hide: bool) {
    HIDE.store(hide, Ordering::Relaxed);
    set_status_bar_hidden(hide);
    if !hide {
        // Fullscreen is over: the swipes' brightness change was only for the video.
        restore_brightness();
        detach_volume_view();
    }
    // SAFETY: the pointer comes from UIKit on the main thread and is used only inside this call.
    let Some(controller) = (unsafe { root_view_controller().as_ref() }) else {
        tracing::warn!("No root view controller to hide the system bars on");
        return;
    };
    answer_from_hide(controller);
    // SAFETY: a plain notification that the preferences changed.
    unsafe {
        let _: () = msg_send![controller, setNeedsStatusBarAppearanceUpdate];
        let _: () = msg_send![controller, setNeedsUpdateOfHomeIndicatorAutoHidden];
        let _: () = msg_send![controller, setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
    }
}

/// Requests a window scene orientation change on iOS 16+ (e.g. rotating to landscape when tapping
/// Fullscreen on an iPhone, or returning to portrait when leaving it) without permanently locking
/// out physical rotation afterwards.
fn apply_orientation(orientation: &str) {
    let mask: usize = match orientation {
        "landscape" => (1 << 3) | (1 << 4),       // UIInterfaceOrientationMaskLandscape
        "portrait" => 1 << 1,                     // UIInterfaceOrientationMaskPortrait
        _ => (1 << 1) | (1 << 3) | (1 << 4),      // UIInterfaceOrientationMaskAllButUpsideDown
    };
    unsafe {
        let Some(prefs_class) = AnyClass::get(c"UIWindowSceneGeometryPreferencesIOS") else {
            return;
        };
        let application: *mut AnyObject = msg_send![class!(UIApplication), sharedApplication];
        let mut window: *mut AnyObject = msg_send![application, keyWindow];
        if window.is_null() {
            let windows: *mut AnyObject = msg_send![application, windows];
            window = msg_send![windows, firstObject];
        }
        if window.is_null() {
            return;
        }
        let scene: *mut AnyObject = msg_send![window, windowScene];
        if scene.is_null() {
            return;
        }
        let alloc_prefs: Allocated<AnyObject> = msg_send![prefs_class, alloc];
        let prefs: Option<Retained<AnyObject>> = msg_send![alloc_prefs, initWithInterfaceOrientations: mask];
        let Some(prefs) = prefs else {
            return;
        };
        let nil: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![scene, requestGeometryUpdateWithPreferences: &*prefs, errorHandler: nil];
    }
}

/// Asks iOS to rotate the window scene to `"landscape"`, `"portrait"`, or `"all"`.
#[tauri::command]
pub fn set_preferred_orientation(app: AppHandle, orientation: String) {
    let _ = app.run_on_main_thread(move || apply_orientation(&orientation));
}

/// Fades the home indicator out while `on` (fullscreen video) and brings it back when off.
#[tauri::command]
pub fn set_immersive(app: AppHandle, on: bool) {
    let _ = app.run_on_main_thread(move || apply(on));
}

/// Runs `work` on the main thread and waits up to `wait` for its answer. For async commands, so that
/// they can wait for the main thread without being on it.
pub(crate) fn on_main_thread<T: Send + 'static>(
    app: &AppHandle,
    wait: Duration,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = sender.send(work());
    })
    .map_err(|error| error.to_string())?;
    receiver.recv_timeout(wait).map_err(|error| error.to_string())
}

/// Starts a brightness or volume swipe and returns the current `(brightness, volume)`, each 0 to 1.
/// The volume view is in the window only for a volume swipe (`with_volume`), so a brightness swipe
/// never touches the system volume pop-up. Volume is -1 when there is no slider yet, which the
/// caller retries. Async so that it can wait for the main thread without being on it.
#[tauri::command]
pub async fn begin_screen_levels(app: AppHandle, with_volume: bool) -> Result<(f64, f64), String> {
    on_main_thread(&app, Duration::from_millis(500), move || {
        if with_volume {
            attach_volume_view();
        } else {
            detach_volume_view();
        }
        (brightness(), system_volume())
    })
}

/// Ends the swipe: the volume view leaves the window, so the system volume pop-up works again.
#[tauri::command]
pub fn end_screen_levels(app: AppHandle) {
    let _ = app.run_on_main_thread(detach_volume_view);
}

#[tauri::command]
pub fn set_screen_brightness(app: AppHandle, value: f64) {
    let _ = app.run_on_main_thread(move || set_brightness(value));
}

#[tauri::command]
pub fn set_system_volume(app: AppHandle, value: f64) {
    let _ = app.run_on_main_thread(move || set_system_volume_level(value));
}

/// Sets the audio session category to `playback`: what lets WebKit hand a video to Picture in Picture and
/// lets sound carry on when the app is not in front. Only the category is set, not the session active,
/// so music playing in another app is not cut until this app really plays something.
pub(crate) fn set_playback_audio_session() {
    // SAFETY: UIKit/AVFoundation calls on the main thread. `error` is only written to by the call.
    unsafe {
        let session: *mut AnyObject = msg_send![class!(AVAudioSession), sharedInstance];
        if session.is_null() {
            return;
        }
        // The constant's value is its own name.
        let category: *mut AnyObject =
            msg_send![class!(NSString), stringWithUTF8String: c"AVAudioSessionCategoryPlayback".as_ptr()];
        let mut error: *mut AnyObject = std::ptr::null_mut();
        let done: Bool = msg_send![session, setCategory: category, error: &mut error];
        if !done.as_bool() {
            tracing::warn!("Could not set the playback audio session category");
        }
    }
}

#[tauri::command]
pub fn configure_audio_session(app: AppHandle) {
    let _ = app.run_on_main_thread(set_playback_audio_session);
}

/// Where the lifecycle notifications find the web view to tell.
static AUTO_PIP_APP: OnceLock<AppHandle> = OnceLock::new();
static LIFECYCLE_OBSERVER: Once = Once::new();

/// Runs a page-side handler in every web view. Script run by the app itself through the web view is
/// treated by WebKit as a user gesture, which starting Picture in Picture needs.
fn tell_pages(script: &str) {
    let Some(app) = AUTO_PIP_APP.get() else {
        return;
    };
    for window in app.webview_windows().values() {
        let _ = window.eval(script);
    }
}

/// The app is about to stop being the active one: a swipe up to the Home Screen, the app switcher, a
/// call, but also Control Center or the notification shade. Picture in Picture cannot be started once
/// the app is in the background, so this is the moment to start it; the next two tell the page whether
/// the app really left or only paused.
extern "C-unwind" fn app_will_resign_active(_observer: &AnyObject, _selector: Sel, _notification: *mut AnyObject) {
    crate::ios_player::note_leaving();
    tell_pages("window.__flowAutoPip && window.__flowAutoPip()");
}

/// The app really went to the background (not a Control Center peek).
extern "C-unwind" fn app_did_enter_background(_observer: &AnyObject, _selector: Sel, _notification: *mut AnyObject) {
    crate::ios_player::keep_sound_in_background();
    tell_pages("window.__flowAutoPipBackground && window.__flowAutoPipBackground()");
}

/// The app is the active one again.
extern "C-unwind" fn app_did_become_active(_observer: &AnyObject, _selector: Sel, _notification: *mut AnyObject) {
    crate::ios_player::bring_picture_back();
    tell_pages("window.__flowAutoPipActive && window.__flowAutoPipActive()");
}

fn register_lifecycle_observer() {
    LIFECYCLE_OBSERVER.call_once(|| {
        // SAFETY: UIKit/Foundation calls on the main thread. The observer object is deliberately never
        // released: it has to outlive the app's use of the notification centre.
        unsafe {
            let Some(mut builder) = ClassBuilder::new(c"FlowLifecycleObserver", class!(NSObject)) else {
                return;
            };
            // The parameter types are left to inference (`_`): spelled out, the `&AnyObject` would pin one
            // lifetime, and registering a method needs the function to work for any.
            builder.add_method(
                sel!(flowAppWillResignActive:),
                app_will_resign_active as extern "C-unwind" fn(_, _, _),
            );
            builder.add_method(
                sel!(flowAppDidEnterBackground:),
                app_did_enter_background as extern "C-unwind" fn(_, _, _),
            );
            builder.add_method(
                sel!(flowAppDidBecomeActive:),
                app_did_become_active as extern "C-unwind" fn(_, _, _),
            );
            let class = builder.register();
            let allocated: Allocated<AnyObject> = msg_send![class, alloc];
            let created: Option<Retained<AnyObject>> = msg_send![allocated, init];
            let Some(observer) = created else {
                return;
            };
            let observer = Retained::into_raw(observer);
            let center: *mut AnyObject = msg_send![class!(NSNotificationCenter), defaultCenter];
            for (name, selector) in [
                (c"UIApplicationWillResignActiveNotification", sel!(flowAppWillResignActive:)),
                (c"UIApplicationDidEnterBackgroundNotification", sel!(flowAppDidEnterBackground:)),
                (c"UIApplicationDidBecomeActiveNotification", sel!(flowAppDidBecomeActive:)),
            ] {
                let name: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: name.as_ptr()];
                let _: () = msg_send![
                    center,
                    addObserver: observer,
                    selector: selector,
                    name: name,
                    object: std::ptr::null_mut::<AnyObject>()
                ];
            }
        }
    });
}

/// Starts telling the page when the app is about to leave the foreground, has left it, and is back.
#[tauri::command]
pub fn register_auto_pip(app: AppHandle) {
    let _ = AUTO_PIP_APP.set(app.clone());
    let _ = app.run_on_main_thread(register_lifecycle_observer);
}

/// Installs the edge answer on the root view controller if it is not there yet, and tells UIKit to ask again.
fn refresh_gesture_edges() {
    // SAFETY: the pointer comes from UIKit on the main thread and is used only inside this call.
    let Some(controller) = (unsafe { root_view_controller().as_ref() }) else {
        return;
    };
    answer_from_hide(controller);
    // SAFETY: a plain notification that the preference changed.
    unsafe {
        let _: () = msg_send![controller, setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
    }
}

/// While a video plays, the first swipe up from the bottom edge is held back by the system (it only shows the
/// home indicator) and reaches the page as an ordinary touch, with the app still in front. That is the one
/// moment Picture in Picture can be started for a swipe: WebKit only accepts it from a real touch, never from
/// script the app runs by itself. The page asks for the hold-back here (`armed`) and starts PiP when the swipe
/// ends; the second swipe then goes home with the video floating.
#[tauri::command]
pub fn set_pip_swipe_armed(app: AppHandle, armed: bool) {
    DEFER_BOTTOM_EDGE.store(armed, Ordering::Relaxed);
    let _ = app.run_on_main_thread(refresh_gesture_edges);
}

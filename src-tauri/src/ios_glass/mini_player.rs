//! Native iOS Liquid Glass floating Music Mini-Player bar rendered cleanly above the `UITabBar`
//! (inspired by Apple Music's iOS 26 `UITabAccessory` capsule).

use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use block2::RcBlock;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::ios_chrome::{on_main_thread, root_view_controller, run_on_main};
use crate::ios_glass::{
    ANIMATION_OPTIONS, CONTROL_EVENT_TOUCH_UP_INSIDE, MAIN_THREAD_TIMEOUT, UIEdgeInsets,
    create_glass_view, ns_string, sf_symbol_sized, uicolor_from_hex,
};

pub const MINI_PLAYER_ACTION_EVENT: &str = "ios-glass-mini-player-action";
pub const MINI_PLAYER_METRICS_EVENT: &str = "ios-glass-mini-player-metrics";

pub const MINI_PLAYER_HEIGHT_PT: f64 = 56.0;
const MINI_GAP_ABOVE_BAR_PT: f64 = 10.0;
const SIDE_MARGIN_PT: f64 = 12.0;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicMiniPlayerState {
    pub visible: bool,
    pub title: String,
    pub artist: String,
    pub artwork_url: Option<String>,
    pub is_playing: bool,
    pub has_next: bool,
    /// Distance from the bottom of the screen to sit above (e.g. native tab bar height or safe area).
    pub bottom_offset: f64,
    /// Extra leading margin on iPad when a navigation rail is visible.
    pub leading_inset: f64,
    pub dark: bool,
    pub accent_hex: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MiniPlayerActionPayload {
    action: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniPlayerMetricsPayload {
    pub reserved_height: f64,
    pub seq: u64,
}

struct MiniPlayerViews {
    pill: *mut AnyObject,
    target: *mut AnyObject,
    bottom_constraint: *mut AnyObject,
    leading_constraint: *mut AnyObject,
    artwork_view: *mut AnyObject,
    title_label: *mut AnyObject,
    artist_label: *mut AnyObject,
    play_button: *mut AnyObject,
    next_button: *mut AnyObject,
    close_button: *mut AnyObject,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static VIEWS: AtomicPtr<MiniPlayerViews> = AtomicPtr::new(std::ptr::null_mut());
static LAST_VISIBLE: AtomicBool = AtomicBool::new(false);
static LAST_REQUESTED_OFFSET_BITS: AtomicU64 = AtomicU64::new(0);
static METRICS_SEQ: AtomicU64 = AtomicU64::new(0);
static VISIBILITY_GEN: AtomicU64 = AtomicU64::new(0);
static ARTWORK_GEN: AtomicU64 = AtomicU64::new(0);
static LAST_ARTWORK_URL: OnceLock<Mutex<Option<String>>> = OnceLock::new();

fn last_artwork_url() -> &'static Mutex<Option<String>> {
    LAST_ARTWORK_URL.get_or_init(|| Mutex::new(None))
}

fn emit_action(action: &'static str) {
    if let Some(app) = APP.get() {
        let _ = app.emit(MINI_PLAYER_ACTION_EVENT, MiniPlayerActionPayload { action });
    }
}

fn next_metrics_seq() -> u64 {
    METRICS_SEQ.fetch_add(1, Ordering::AcqRel) + 1
}

fn emit_metrics(reserved_height: f64, seq: u64) {
    if let Some(app) = APP.get() {
        let _ = app.emit(
            MINI_PLAYER_METRICS_EVENT,
            MiniPlayerMetricsPayload {
                reserved_height,
                seq,
            },
        );
    }
}

extern "C-unwind" fn on_expand_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("expand");
}

extern "C-unwind" fn on_play_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("togglePlay");
}

extern "C-unwind" fn on_next_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("next");
}

extern "C-unwind" fn on_close_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("close");
}

fn mini_target_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowGlassMiniPlayerTarget", class!(NSObject))
            .expect("FlowGlassMiniPlayerTarget class registration");
        builder.add_method(
            sel!(flowMiniExpand:),
            on_expand_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowMiniPlay:),
            on_play_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowMiniNext:),
            on_next_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowMiniClose:),
            on_close_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.register()
    })
}

unsafe fn make_control_btn(
    symbol: &str,
    size: f64,
    width: f64,
    target: *mut AnyObject,
    action: Sel,
    secondary: bool,
) -> *mut AnyObject {
    unsafe {
        let btn: *mut AnyObject = msg_send![class!(UIButton), buttonWithType: 1_isize];
        let _: () = msg_send![btn, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let img = sf_symbol_sized(symbol, size, 6); // UIImageSymbolWeightSemibold = 6
        if !img.is_null() {
            let _: () = msg_send![btn, setImage: img, forState: 0_usize];
        }
        let color: *mut AnyObject = if secondary {
            msg_send![class!(UIColor), secondaryLabelColor]
        } else {
            msg_send![class!(UIColor), labelColor]
        };
        let _: () = msg_send![btn, setTintColor: color];
        let _: () = msg_send![
            btn,
            addTarget: target,
            action: action,
            forControlEvents: CONTROL_EVENT_TOUCH_UP_INSIDE
        ];
        let w: *mut AnyObject = msg_send![btn, widthAnchor];
        let h: *mut AnyObject = msg_send![btn, heightAnchor];
        let cw: *mut AnyObject = msg_send![w, constraintEqualToConstant: width];
        let ch: *mut AnyObject = msg_send![h, constraintEqualToConstant: 40.0_f64];
        let _: () = msg_send![cw, setActive: Bool::YES];
        let _: () = msg_send![ch, setActive: Bool::YES];
        btn
    }
}

unsafe fn ensure_mini_player() -> Option<(&'static MiniPlayerViews, *mut AnyObject)> {
    let root = root_view_controller();
    if root.is_null() {
        return None;
    }
    let root_view: *mut AnyObject = unsafe { msg_send![root, view] };
    if root_view.is_null() {
        return None;
    }
    let existing = VIEWS.load(Ordering::Acquire);
    if !existing.is_null() {
        return Some((unsafe { &*existing }, root_view));
    }

    unsafe {
        let pill = create_glass_view(true, false, 22.0)?;
        let content: *mut AnyObject = msg_send![pill, contentView];

        let alloc_target: Allocated<AnyObject> = msg_send![mini_target_class(), alloc];
        let target: Option<Retained<AnyObject>> = msg_send![alloc_target, init];
        let target = Retained::into_raw(target?);

        // Tap gesture on the pill background expands the full music player.
        let tap_alloc: Allocated<AnyObject> = msg_send![class!(UITapGestureRecognizer), alloc];
        let tap: Option<Retained<AnyObject>> =
            msg_send![tap_alloc, initWithTarget: target, action: sel!(flowMiniExpand:)];
        if let Some(tap) = tap {
            let _: () = msg_send![content, addGestureRecognizer: &*tap];
        }

        // Artwork thumbnail (40x40 rounded 10pt)
        let art_alloc: Allocated<AnyObject> = msg_send![class!(UIImageView), alloc];
        let art: Option<Retained<AnyObject>> = msg_send![art_alloc, init];
        let artwork_view = Retained::into_raw(art?);
        let _: () = msg_send![artwork_view, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![artwork_view, setContentMode: 2_isize]; // ScaleAspectFill
        let _: () = msg_send![artwork_view, setClipsToBounds: Bool::YES];
        let art_bg: *mut AnyObject = msg_send![class!(UIColor), tertiarySystemFillColor];
        let _: () = msg_send![artwork_view, setBackgroundColor: art_bg];
        let art_layer: *mut AnyObject = msg_send![artwork_view, layer];
        let _: () = msg_send![art_layer, setCornerRadius: 10.0_f64];
        let placeholder = sf_symbol_sized("music.note", 18.0, 5);
        if !placeholder.is_null() {
            let _: () = msg_send![artwork_view, setImage: placeholder];
        }
        let sec_label: *mut AnyObject = msg_send![class!(UIColor), secondaryLabelColor];
        let _: () = msg_send![artwork_view, setTintColor: sec_label];

        // Title + Artist vertical stack
        let text_stack_alloc: Allocated<AnyObject> = msg_send![class!(UIStackView), alloc];
        let text_stack: Option<Retained<AnyObject>> = msg_send![text_stack_alloc, init];
        let text_stack = Retained::into_raw(text_stack?);
        let _: () = msg_send![text_stack, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![text_stack, setAxis: 1_isize]; // Vertical
        let _: () = msg_send![text_stack, setSpacing: 1.0_f64];
        let _: () = msg_send![text_stack, setUserInteractionEnabled: Bool::NO];

        let title_alloc: Allocated<AnyObject> = msg_send![class!(UILabel), alloc];
        let title_obj: Option<Retained<AnyObject>> = msg_send![title_alloc, init];
        let title_label = Retained::into_raw(title_obj?);
        let title_font: *mut AnyObject =
            msg_send![class!(UIFont), systemFontOfSize: 14.0_f64, weight: 0.23_f64];
        let label_color: *mut AnyObject = msg_send![class!(UIColor), labelColor];
        let _: () = msg_send![title_label, setFont: title_font];
        let _: () = msg_send![title_label, setTextColor: label_color];
        let _: () = msg_send![title_label, setLineBreakMode: 4_isize];
        let _: () = msg_send![title_label, setNumberOfLines: 1_isize];

        let artist_alloc: Allocated<AnyObject> = msg_send![class!(UILabel), alloc];
        let artist_obj: Option<Retained<AnyObject>> = msg_send![artist_alloc, init];
        let artist_label = Retained::into_raw(artist_obj?);
        let artist_font: *mut AnyObject = msg_send![class!(UIFont), systemFontOfSize: 12.0_f64];
        let _: () = msg_send![artist_label, setFont: artist_font];
        let _: () = msg_send![artist_label, setTextColor: sec_label];
        let _: () = msg_send![artist_label, setLineBreakMode: 4_isize];
        let _: () = msg_send![artist_label, setNumberOfLines: 1_isize];

        let _: () = msg_send![text_stack, addArrangedSubview: title_label];
        let _: () = msg_send![text_stack, addArrangedSubview: artist_label];

        let play_button = make_control_btn("play.fill", 18.0, 36.0, target, sel!(flowMiniPlay:), false);
        let next_button =
            make_control_btn("forward.fill", 16.0, 34.0, target, sel!(flowMiniNext:), false);
        let close_button =
            make_control_btn("xmark", 13.5, 28.0, target, sel!(flowMiniClose:), true);

        let row_alloc: Allocated<AnyObject> = msg_send![class!(UIStackView), alloc];
        let row: Option<Retained<AnyObject>> = msg_send![row_alloc, init];
        let row = Retained::into_raw(row?);
        let _: () = msg_send![row, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![row, setAxis: 0_isize];
        let _: () = msg_send![row, setAlignment: 3_isize];
        let _: () = msg_send![row, setSpacing: 8.0_f64];

        let aw: *mut AnyObject = msg_send![artwork_view, widthAnchor];
        let ah: *mut AnyObject = msg_send![artwork_view, heightAnchor];
        let caw: *mut AnyObject = msg_send![aw, constraintEqualToConstant: 40.0_f64];
        let cah: *mut AnyObject = msg_send![ah, constraintEqualToConstant: 40.0_f64];
        let _: () = msg_send![caw, setActive: Bool::YES];
        let _: () = msg_send![cah, setActive: Bool::YES];

        for sub in [artwork_view, text_stack, play_button, next_button, close_button] {
            let _: () = msg_send![row, addArrangedSubview: sub];
        }
        let _: () = msg_send![content, addSubview: row];

        let rl: *mut AnyObject = msg_send![row, leadingAnchor];
        let rr: *mut AnyObject = msg_send![row, trailingAnchor];
        let rcy: *mut AnyObject = msg_send![row, centerYAnchor];
        let cl: *mut AnyObject = msg_send![content, leadingAnchor];
        let cr: *mut AnyObject = msg_send![content, trailingAnchor];
        let ccy: *mut AnyObject = msg_send![content, centerYAnchor];

        let c1: *mut AnyObject = msg_send![rl, constraintEqualToAnchor: cl, constant: 8.0_f64];
        let c2: *mut AnyObject = msg_send![rr, constraintEqualToAnchor: cr, constant: -8.0_f64];
        let c3: *mut AnyObject = msg_send![rcy, constraintEqualToAnchor: ccy];
        for c in [c1, c2, c3] {
            let _: () = msg_send![c, setActive: Bool::YES];
        }

        let _: () = msg_send![pill, setAlpha: 0.0_f64];
        let _: () = msg_send![pill, setHidden: Bool::YES];
        let _: () = msg_send![pill, setUserInteractionEnabled: Bool::NO];
        let _: () = msg_send![root_view, addSubview: pill];

        let safe_guide: *mut AnyObject = msg_send![root_view, safeAreaLayoutGuide];
        let safe_leading: *mut AnyObject = msg_send![safe_guide, leadingAnchor];
        let safe_trailing: *mut AnyObject = msg_send![safe_guide, trailingAnchor];
        let root_bottom: *mut AnyObject = msg_send![root_view, bottomAnchor];

        let p_l: *mut AnyObject = msg_send![pill, leadingAnchor];
        let p_r: *mut AnyObject = msg_send![pill, trailingAnchor];
        let p_b: *mut AnyObject = msg_send![pill, bottomAnchor];
        let p_h: *mut AnyObject = msg_send![pill, heightAnchor];

        let lead_c: Option<Retained<AnyObject>> =
            msg_send![p_l, constraintEqualToAnchor: safe_leading, constant: SIDE_MARGIN_PT];
        let trail_c: *mut AnyObject =
            msg_send![p_r, constraintEqualToAnchor: safe_trailing, constant: -SIDE_MARGIN_PT];
        let bottom_c: Option<Retained<AnyObject>> =
            msg_send![p_b, constraintEqualToAnchor: root_bottom, constant: 0.0_f64];
        let height_c: *mut AnyObject =
            msg_send![p_h, constraintEqualToConstant: MINI_PLAYER_HEIGHT_PT];

        let leading_constraint = Retained::into_raw(lead_c?);
        let bottom_constraint = Retained::into_raw(bottom_c?);
        let _: () = msg_send![leading_constraint, setActive: Bool::YES];
        let _: () = msg_send![trail_c, setActive: Bool::YES];
        let _: () = msg_send![bottom_constraint, setActive: Bool::YES];
        let _: () = msg_send![height_c, setActive: Bool::YES];

        let boxed = Box::into_raw(Box::new(MiniPlayerViews {
            pill,
            target,
            bottom_constraint,
            leading_constraint,
            artwork_view,
            title_label,
            artist_label,
            play_button,
            next_button,
            close_button,
        }));
        VIEWS.store(boxed, Ordering::Release);
        let _: () = msg_send![root_view, layoutIfNeeded];
        Some((&*boxed, root_view))
    }
}

fn load_artwork_async(url: Option<String>) {
    let changed = {
        let Ok(mut slot) = last_artwork_url().lock() else {
            return;
        };
        if *slot == url {
            false
        } else {
            *slot = url.clone();
            true
        }
    };
    if !changed {
        return;
    }

    let generation = ARTWORK_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    let Some(url) = url.filter(|u| u.starts_with("http://") || u.starts_with("https://")) else {
        run_on_main(move || unsafe {
            if ARTWORK_GEN.load(Ordering::Acquire) != generation {
                return;
            }
            let ptr = VIEWS.load(Ordering::Acquire);
            if ptr.is_null() {
                return;
            }
            let views = &*ptr;
            let _: () = msg_send![views.artwork_view, setContentMode: 4_isize]; // Center
            let placeholder = sf_symbol_sized("music.note", 18.0, 5);
            if !placeholder.is_null() {
                let _: () = msg_send![views.artwork_view, setImage: placeholder];
            }
        });
        return;
    };

    std::thread::spawn(move || {
        let bytes = unsafe {
            let ns_u = ns_string(&url);
            if ns_u.is_null() {
                return;
            }
            let ns_url: *mut AnyObject = msg_send![class!(NSURL), URLWithString: ns_u];
            if ns_url.is_null() {
                return;
            }
            let data: *mut AnyObject = msg_send![class!(NSData), dataWithContentsOfURL: ns_url];
            if data.is_null() {
                return;
            }
            let len: usize = msg_send![data, length];
            if len == 0 || len > 4 * 1024 * 1024 {
                return;
            }
            let ptr: *const u8 = msg_send![data, bytes];
            if ptr.is_null() {
                return;
            }
            std::slice::from_raw_parts(ptr, len).to_vec()
        };

        run_on_main(move || unsafe {
            if ARTWORK_GEN.load(Ordering::Acquire) != generation {
                return;
            }
            let ptr = VIEWS.load(Ordering::Acquire);
            if ptr.is_null() {
                return;
            }
            let views = &*ptr;
            let data: *mut AnyObject =
                msg_send![class!(NSData), dataWithBytes: bytes.as_ptr(), length: bytes.len()];
            if data.is_null() {
                return;
            }
            let image: *mut AnyObject = msg_send![class!(UIImage), imageWithData: data];
            if !image.is_null() {
                let _: () = msg_send![views.artwork_view, setContentMode: 2_isize]; // ScaleAspectFill
                let _: () = msg_send![views.artwork_view, setImage: image];
            }
        });
    });
}

#[tauri::command]
pub async fn ios_glass_update_music_mini_player(
    app: AppHandle,
    state: MusicMiniPlayerState,
) -> Result<MiniPlayerMetricsPayload, String> {
    let _ = APP.set(app.clone());
    let art_url = if state.visible {
        state.artwork_url.clone()
    } else {
        None
    };

    let metrics = on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let Some((views, root_view)) = ensure_mini_player() else {
            return MiniPlayerMetricsPayload {
                reserved_height: 0.0,
                seq: next_metrics_seq(),
            };
        };
        let _ = views.target;
        let _ = views.close_button;

        // Style polarity + accent tint.
        let style: isize = if state.dark { 2 } else { 1 };
        let _: () = msg_send![views.pill, setOverrideUserInterfaceStyle: style];
        if let Some(hex) = state.accent_hex.as_deref() {
            let color = uicolor_from_hex(hex);
            if !color.is_null() {
                let _: () = msg_send![views.artwork_view, setTintColor: color];
            }
        }

        // Metadata + playback controls.
        let ns_title = ns_string(&state.title);
        let ns_artist = ns_string(&state.artist);
        let _: () = msg_send![views.title_label, setText: ns_title];
        let _: () = msg_send![views.artist_label, setText: ns_artist];
        let _: () = msg_send![views.artist_label, setHidden: Bool::new(state.artist.is_empty())];

        let play_icon = sf_symbol_sized(
            if state.is_playing {
                "pause.fill"
            } else {
                "play.fill"
            },
            18.0,
            6,
        );
        if !play_icon.is_null() {
            let _: () = msg_send![views.play_button, setImage: play_icon, forState: 0_usize];
        }
        let _: () = msg_send![views.next_button, setHidden: Bool::new(!state.has_next)];

        // Horizontal inset (clears iPad navigation rail when present).
        let lead = SIDE_MARGIN_PT + state.leading_inset.max(0.0);
        let _: () = msg_send![views.leading_constraint, setConstant: lead];

        // Vertical position above tab bar (or directly above the home indicator when tab bar is hidden).
        // Also guard natively against a stale 0 bottom_offset while the native UITabBar is visible
        // (e.g. on the exact render frame when collapsing the full-screen music player).
        let insets: UIEdgeInsets = msg_send![root_view, safeAreaInsets];
        LAST_REQUESTED_OFFSET_BITS.store(state.bottom_offset.to_bits(), Ordering::Release);
        let native_tab_h = crate::ios_glass::tab_bar::current_visible_height();
        let effective_offset = state.bottom_offset.max(native_tab_h);
        let base_bottom = if effective_offset > 0.0 {
            effective_offset
        } else {
            insets.bottom.max(0.0)
        };
        let resting_bottom = -(base_bottom + MINI_GAP_ABOVE_BAR_PT);
        let hidden_bottom = resting_bottom + 40.0;

        let was_visible = LAST_VISIBLE.swap(state.visible, Ordering::AcqRel);
        let generation = VISIBILITY_GEN.fetch_add(1, Ordering::AcqRel) + 1;
        let target_constant = if state.visible {
            resting_bottom
        } else {
            hidden_bottom
        };
        let target_alpha = if state.visible { 1.0_f64 } else { 0.0_f64 };
        let prev_constant: f64 = msg_send![views.bottom_constraint, constant];
        let position_changed = (prev_constant - target_constant).abs() > 0.5;

        if state.visible {
            let _: () = msg_send![views.pill, setHidden: Bool::NO];
            let _: () = msg_send![views.pill, setUserInteractionEnabled: Bool::YES];
        } else {
            let _: () = msg_send![views.pill, setUserInteractionEnabled: Bool::NO];
        }

        let _: () = msg_send![views.bottom_constraint, setConstant: target_constant];

        if was_visible != state.visible || (state.visible && position_changed) {
            let pill_addr = views.pill as usize;
            let root_addr = root_view as usize;
            let visible_now = state.visible;
            let animations = RcBlock::new(move || {
                let _: () = msg_send![pill_addr as *mut AnyObject, setAlpha: target_alpha];
                let _: () = msg_send![root_addr as *mut AnyObject, layoutIfNeeded];
            });
            let completion = RcBlock::new(move |_finished: Bool| {
                if !visible_now && VISIBILITY_GEN.load(Ordering::Acquire) == generation {
                    let _: () = msg_send![pill_addr as *mut AnyObject, setHidden: Bool::YES];
                }
            });
            let _: () = msg_send![
                class!(UIView),
                animateWithDuration: 0.30_f64,
                delay: 0.0_f64,
                usingSpringWithDamping: 0.88_f64,
                initialSpringVelocity: 0.0_f64,
                options: ANIMATION_OPTIONS,
                animations: &*animations,
                completion: &*completion
            ];
        } else {
            let _: () = msg_send![views.pill, setAlpha: target_alpha];
            let _: () = msg_send![views.pill, setHidden: Bool::new(!state.visible)];
            let _: () = msg_send![root_view, layoutIfNeeded];
        }

        let reserved_height = if state.visible {
            (base_bottom + MINI_GAP_ABOVE_BAR_PT + MINI_PLAYER_HEIGHT_PT).round()
        } else {
            0.0
        };
        MiniPlayerMetricsPayload {
            reserved_height,
            seq: next_metrics_seq(),
        }
    })?;

    if state.visible {
        load_artwork_async(art_url);
    }
    Ok(metrics)
}

/// Keeps a visible music mini-player docked above the native tab bar whenever the tab bar's own
/// visibility changes (regardless of the order React effects fire across components). Main thread.
pub(crate) unsafe fn sync_with_tab_bar(root_view: *mut AnyObject, animated: bool) {
    if !LAST_VISIBLE.load(Ordering::Acquire) {
        return;
    }
    let ptr = VIEWS.load(Ordering::Acquire);
    if ptr.is_null() || root_view.is_null() {
        return;
    }
    unsafe {
        let views = &*ptr;
        let insets: UIEdgeInsets = msg_send![root_view, safeAreaInsets];
        let tab_h = crate::ios_glass::tab_bar::current_visible_height();
        let requested = f64::from_bits(LAST_REQUESTED_OFFSET_BITS.load(Ordering::Acquire));
        let base_bottom = if tab_h > 0.0 {
            tab_h.max(requested)
        } else {
            insets.bottom.max(0.0)
        };
        let target_constant = -(base_bottom + MINI_GAP_ABOVE_BAR_PT);
        let reserved = (base_bottom + MINI_GAP_ABOVE_BAR_PT + MINI_PLAYER_HEIGHT_PT).round();
        let prev_constant: f64 = msg_send![views.bottom_constraint, constant];
        let seq = next_metrics_seq();
        if (prev_constant - target_constant).abs() <= 0.5 {
            emit_metrics(reserved, seq);
            return;
        }
        let _: () = msg_send![views.bottom_constraint, setConstant: target_constant];
        emit_metrics(reserved, seq);
        if animated {
            let root_addr = root_view as usize;
            let animations = RcBlock::new(move || {
                let _: () = msg_send![root_addr as *mut AnyObject, layoutIfNeeded];
            });
            let completion = RcBlock::new(move |_finished: Bool| {});
            let _: () = msg_send![
                class!(UIView),
                animateWithDuration: 0.30_f64,
                delay: 0.0_f64,
                usingSpringWithDamping: 0.88_f64,
                initialSpringVelocity: 0.0_f64,
                options: ANIMATION_OPTIONS,
                animations: &*animations,
                completion: &*completion
            ];
        } else {
            let _: () = msg_send![root_view, layoutIfNeeded];
        }
    }
}

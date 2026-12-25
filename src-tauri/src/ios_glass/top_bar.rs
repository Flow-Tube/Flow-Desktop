//! Native iOS Liquid Glass floating Top Bar and Search Bar (`UIGlassContainerEffect` +
//! interactive `UIGlassEffect` capsule pills) rendered above the `WKWebView`.

use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU64, Ordering};
use std::sync::OnceLock;

use block2::RcBlock;
use objc2::encode::{Encoding, RefEncode};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::ios_chrome::{on_main_thread, root_view_controller};
use crate::ios_glass::player::brand_logo;
use crate::ios_glass::{
    ANIMATION_OPTIONS, CGAffineTransform, CGRect, CONTROL_EVENT_EDITING_CHANGED, CONTROL_EVENT_EDITING_DID_END_ON_EXIT,
    CONTROL_EVENT_TOUCH_UP_INSIDE, MAIN_THREAD_TIMEOUT, UIEdgeInsets, create_glass_container,
    create_glass_view, glass_effect, ns_string, pin_edges, rust_string, sf_symbol_sized,
    uicolor_from_hex,
};

pub const TOPBAR_ACTION_EVENT: &str = "ios-glass-topbar-action";
pub const SEARCH_CHANGED_EVENT: &str = "ios-glass-search-changed";
pub const SEARCH_SUBMITTED_EVENT: &str = "ios-glass-search-submitted";
pub const SEARCH_CLOSED_EVENT: &str = "ios-glass-search-closed";
pub const KEYBOARD_EVENT: &str = "ios-glass-keyboard";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct KeyboardPayload {
    height: f64,
    duration: f64,
}

const BAR_HEIGHT_PT: f64 = 44.0;
/// The home page's title while the logo setting is on.
const APP_NAME: &str = "Flow";
const TOP_MARGIN_PT: f64 = 6.0;
const BOTTOM_BREATHING_PT: f64 = 8.0;
const SIDE_MARGIN_PT: f64 = 12.0;
const LOGO_HEIGHT_PT: f64 = 24.0;
const LOGO_TITLE_GAP_PT: f64 = 8.0;
const HIDE_OFFSET_PT: f64 = -96.0;
/// As long as the push in App.css (`page-push`), which the bar moves along with.
const PAGE_PUSH_SECONDS: f64 = 0.36;
/// The bar lies over the page that comes in, so it is gone before that page is there, and back after it.
const PAGE_PUSH_FADE_SECONDS: f64 = 0.16;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopBarConfig {
    pub visible: bool,
    pub animated: bool,
    /// Points the page under the bar moves by while another page covers it, which the bar then moves along
    /// with instead of leaving upwards; 0 otherwise.
    #[serde(default)]
    pub page_shift: f64,
    pub title: String,
    /// Flow's badge before the title, on the pages the tab bar opens.
    pub show_logo: bool,
    pub show_back: bool,
    pub show_menu: bool,
    pub show_settings: bool,
    pub unread_count: u32,
    pub searching: bool,
    pub search_placeholder: String,
    pub search_query: String,
    /// Extra leading margin (e.g. iPad navigation rail width) so the floating pills clear the rail.
    pub leading_inset: f64,
    pub dark: bool,
    pub accent_hex: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopBarMetrics {
    /// Resting space occupied from the top of the screen down past the floating top bar, in pt.
    pub height: f64,
    /// Top safe-area inset (status bar / Dynamic Island), in pt.
    pub safe_top: f64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TopBarActionPayload {
    action: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchQueryPayload {
    query: String,
}

#[repr(C)]
struct CGColor {
    _priv: [u8; 0],
}
// SAFETY: opaque CoreGraphics `CGColor` pointer (`CGColorRef`).
unsafe impl RefEncode for CGColor {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGColor", &[]));
}

struct TopBarViews {
    scrim: *mut AnyObject,
    container: *mut AnyObject,
    target: *mut AnyObject,
    top_constraint: *mut AnyObject,
    leading_constraint: *mut AnyObject,
    // Normal mode
    left_pill: *mut AnyObject,
    left_button: *mut AnyObject,
    left_button_width: *mut AnyObject,
    left_stack_leading: *mut AnyObject,
    left_stack_trailing: *mut AnyObject,
    title_button: *mut AnyObject,
    right_pill: *mut AnyObject,
    search_button: *mut AnyObject,
    bell_button: *mut AnyObject,
    bell_badge: *mut AnyObject,
    settings_button: *mut AnyObject,
    profile_button: *mut AnyObject,
    // Search mode
    search_pill: *mut AnyObject,
    search_field: *mut AnyObject,
    cancel_pill: *mut AnyObject,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static VIEWS: AtomicPtr<TopBarViews> = AtomicPtr::new(std::ptr::null_mut());
static LAST_VISIBLE: AtomicBool = AtomicBool::new(false);
static LAST_SEARCHING: AtomicBool = AtomicBool::new(false);
static SHOW_BACK_STATE: AtomicBool = AtomicBool::new(false);
/// The left pill has no glass: the logo and a page's name stand on their own.
static LEFT_PLAIN: AtomicBool = AtomicBool::new(false);
static VISIBILITY_GEN: AtomicU64 = AtomicU64::new(0);

fn emit_action(action: &'static str) {
    if let Some(app) = APP.get() {
        let _ = app.emit(TOPBAR_ACTION_EVENT, TopBarActionPayload { action });
    }
}

extern "C-unwind" fn on_left_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    let action = if SHOW_BACK_STATE.load(Ordering::Acquire) {
        "back"
    } else {
        "menu"
    };
    emit_action(action);
}

extern "C-unwind" fn on_title_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("logo");
}

extern "C-unwind" fn on_search_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("search");
}

extern "C-unwind" fn on_notifications_tapped(
    _this: &AnyObject,
    _sel: Sel,
    _sender: *mut AnyObject,
) {
    emit_action("notifications");
}

extern "C-unwind" fn on_settings_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("settings");
}

extern "C-unwind" fn on_profile_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    emit_action("profile");
}

extern "C-unwind" fn on_search_cancel_tapped(
    _this: &AnyObject,
    _sel: Sel,
    _sender: *mut AnyObject,
) {
    unsafe {
        let ptr = VIEWS.load(Ordering::Acquire);
        if !ptr.is_null() {
            let views = &*ptr;
            let _: Bool = msg_send![views.search_field, resignFirstResponder];
        }
    }
    if let Some(app) = APP.get() {
        let _ = app.emit(SEARCH_CLOSED_EVENT, ());
    }
}

extern "C-unwind" fn on_search_changed(_this: &AnyObject, _sel: Sel, sender: *mut AnyObject) {
    if sender.is_null() {
        return;
    }
    let query = unsafe {
        let ns_text: *mut AnyObject = msg_send![sender, text];
        rust_string(ns_text)
    };
    if let Some(app) = APP.get() {
        let _ = app.emit(SEARCH_CHANGED_EVENT, SearchQueryPayload { query });
    }
}

extern "C-unwind" fn on_search_submitted(_this: &AnyObject, _sel: Sel, sender: *mut AnyObject) {
    if sender.is_null() {
        return;
    }
    let query = unsafe {
        let ns_text: *mut AnyObject = msg_send![sender, text];
        let _: Bool = msg_send![sender, resignFirstResponder];
        rust_string(ns_text)
    };
    if let Some(app) = APP.get() {
        let _ = app.emit(SEARCH_SUBMITTED_EVENT, SearchQueryPayload { query });
    }
}

extern "C-unwind" fn on_keyboard_will_change_frame(
    _this: &AnyObject,
    _sel: Sel,
    notification: *mut AnyObject,
) {
    if notification.is_null() {
        return;
    }
    unsafe {
        let user_info: *mut AnyObject = msg_send![notification, userInfo];
        if user_info.is_null() {
            return;
        }
        let frame_key = ns_string("UIKeyboardFrameEndUserInfoKey");
        let dur_key = ns_string("UIKeyboardAnimationDurationUserInfoKey");
        let frame_val: *mut AnyObject = msg_send![user_info, objectForKey: frame_key];
        let dur_val: *mut AnyObject = msg_send![user_info, objectForKey: dur_key];
        let duration: f64 = if !dur_val.is_null() {
            msg_send![dur_val, doubleValue]
        } else {
            0.25
        };
        let mut height = 0.0_f64;
        if !frame_val.is_null() {
            let kb_frame: CGRect = msg_send![frame_val, CGRectValue];
            let root = root_view_controller();
            if !root.is_null() {
                let root_view: *mut AnyObject = msg_send![root, view];
                if !root_view.is_null() {
                    let nil: *mut AnyObject = std::ptr::null_mut();
                    let local_kb: CGRect = msg_send![root_view, convertRect: kb_frame, fromView: nil];
                    let bounds: CGRect = msg_send![root_view, bounds];
                    height = (bounds.size.height - local_kb.origin.y).clamp(0.0, bounds.size.height);
                }
            }
        }
        if let Some(app) = APP.get() {
            let _ = app.emit(KEYBOARD_EVENT, KeyboardPayload { height, duration });
        }
    }
}

extern "C-unwind" fn on_keyboard_will_hide(
    _this: &AnyObject,
    _sel: Sel,
    notification: *mut AnyObject,
) {
    let duration = unsafe {
        if notification.is_null() {
            0.25
        } else {
            let user_info: *mut AnyObject = msg_send![notification, userInfo];
            if user_info.is_null() {
                0.25
            } else {
                let dur_key = ns_string("UIKeyboardAnimationDurationUserInfoKey");
                let dur_val: *mut AnyObject = msg_send![user_info, objectForKey: dur_key];
                if !dur_val.is_null() {
                    msg_send![dur_val, doubleValue]
                } else {
                    0.25
                }
            }
        }
    };
    if let Some(app) = APP.get() {
        let _ = app.emit(KEYBOARD_EVENT, KeyboardPayload { height: 0.0, duration });
    }
}

extern "C-unwind" fn scrim_layer_class(_this: &AnyClass, _sel: Sel) -> *const AnyClass {
    class!(CAGradientLayer) as *const AnyClass
}

fn status_bar_scrim_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowStatusBarScrimView", class!(UIView))
            .expect("FlowStatusBarScrimView class registration");
        builder.add_class_method(
            sel!(layerClass),
            scrim_layer_class as extern "C-unwind" fn(_, _) -> _,
        );
        builder.register()
    })
}

fn top_bar_target_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowGlassTopBarTarget", class!(NSObject))
            .expect("FlowGlassTopBarTarget class registration");
        builder.add_method(
            sel!(flowTopBarLeft:),
            on_left_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarTitle:),
            on_title_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarSearch:),
            on_search_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarNotifications:),
            on_notifications_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarSettings:),
            on_settings_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarProfile:),
            on_profile_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarSearchCancel:),
            on_search_cancel_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarSearchChanged:),
            on_search_changed as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowTopBarSearchSubmitted:),
            on_search_submitted as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowKeyboardWillChangeFrame:),
            on_keyboard_will_change_frame as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(flowKeyboardWillHide:),
            on_keyboard_will_hide as extern "C-unwind" fn(_, _, _),
        );
        builder.register()
    })
}

unsafe fn make_icon_button(
    symbol: &str,
    point_size: f64,
    target: *mut AnyObject,
    action: Sel,
    width: f64,
) -> *mut AnyObject {
    unsafe {
        let btn: *mut AnyObject = msg_send![class!(UIButton), buttonWithType: 1_isize];
        let _: () = msg_send![btn, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let img = sf_symbol_sized(symbol, point_size, 5); // UIImageSymbolWeightMedium = 5
        if !img.is_null() {
            let _: () = msg_send![btn, setImage: img, forState: 0_usize];
        }
        let label_color: *mut AnyObject = msg_send![class!(UIColor), labelColor];
        let _: () = msg_send![btn, setTintColor: label_color];
        let _: () = msg_send![
            btn,
            addTarget: target,
            action: action,
            forControlEvents: CONTROL_EVENT_TOUCH_UP_INSIDE
        ];
        let w_anchor: *mut AnyObject = msg_send![btn, widthAnchor];
        let h_anchor: *mut AnyObject = msg_send![btn, heightAnchor];
        let cw: *mut AnyObject = msg_send![w_anchor, constraintEqualToConstant: width];
        let ch: *mut AnyObject = msg_send![h_anchor, constraintEqualToConstant: BAR_HEIGHT_PT];
        let _: () = msg_send![cw, setActive: Bool::YES];
        let _: () = msg_send![ch, setActive: Bool::YES];
        btn
    }
}

unsafe fn ensure_top_bar() -> Option<(&'static TopBarViews, *mut AnyObject)> {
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
        let container = create_glass_container(10.0)?;
        let container_content: *mut AnyObject = msg_send![container, contentView];

        let alloc_target: Allocated<AnyObject> = msg_send![top_bar_target_class(), alloc];
        let target: Option<Retained<AnyObject>> = msg_send![alloc_target, init];
        let target = Retained::into_raw(target?);

        // Observe iOS keyboard frame changes so the floating mini player rides above the keyboard
        // during Search (matching the native YouTube iOS app).
        let center: *mut AnyObject = msg_send![class!(NSNotificationCenter), defaultCenter];
        let nil_obj: *mut AnyObject = std::ptr::null_mut();
        let kb_change = ns_string("UIKeyboardWillChangeFrameNotification");
        let kb_hide = ns_string("UIKeyboardWillHideNotification");
        let _: () = msg_send![
            center,
            addObserver: target,
            selector: sel!(flowKeyboardWillChangeFrame:),
            name: kb_change,
            object: nil_obj
        ];
        let _: () = msg_send![
            center,
            addObserver: target,
            selector: sel!(flowKeyboardWillHide:),
            name: kb_hide,
            object: nil_obj
        ];

        // --- Left glass pill (menu/back + title) ---
        let left_pill = create_glass_view(true, true, BAR_HEIGHT_PT / 2.0)?;
        let left_content: *mut AnyObject = msg_send![left_pill, contentView];

        let left_stack_alloc: Allocated<AnyObject> = msg_send![class!(UIStackView), alloc];
        let left_stack: Option<Retained<AnyObject>> = msg_send![left_stack_alloc, init];
        let left_stack = Retained::into_raw(left_stack?);
        let _: () = msg_send![left_stack, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![left_stack, setAxis: 0_isize];
        let _: () = msg_send![left_stack, setAlignment: 3_isize];
        let _: () = msg_send![left_stack, setSpacing: 2.0_f64];

        let left_button: *mut AnyObject = msg_send![class!(UIButton), buttonWithType: 1_isize];
        let _: () = msg_send![left_button, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let left_img = sf_symbol_sized("line.3.horizontal", 17.0, 5);
        if !left_img.is_null() {
            let _: () = msg_send![left_button, setImage: left_img, forState: 0_usize];
        }
        let left_label_color: *mut AnyObject = msg_send![class!(UIColor), labelColor];
        let _: () = msg_send![left_button, setTintColor: left_label_color];
        let _: () = msg_send![
            left_button,
            addTarget: target,
            action: sel!(flowTopBarLeft:),
            forControlEvents: CONTROL_EVENT_TOUCH_UP_INSIDE
        ];
        let lb_w_anchor: *mut AnyObject = msg_send![left_button, widthAnchor];
        let lb_h_anchor: *mut AnyObject = msg_send![left_button, heightAnchor];
        let lb_cw: Option<Retained<AnyObject>> =
            msg_send![lb_w_anchor, constraintEqualToConstant: 38.0_f64];
        let lb_ch: *mut AnyObject =
            msg_send![lb_h_anchor, constraintEqualToConstant: BAR_HEIGHT_PT];
        let left_button_width = Retained::into_raw(lb_cw?);
        let _: () = msg_send![left_button_width, setActive: Bool::YES];
        let _: () = msg_send![lb_ch, setActive: Bool::YES];

        let title_button: *mut AnyObject = msg_send![class!(UIButton), buttonWithType: 1_isize];
        let _: () = msg_send![title_button, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let label_color: *mut AnyObject = msg_send![class!(UIColor), labelColor];
        let _: () = msg_send![title_button, setTitleColor: label_color, forState: 0_usize];
        let title_label: *mut AnyObject = msg_send![title_button, titleLabel];
        if !title_label.is_null() {
            let font: *mut AnyObject =
                msg_send![class!(UIFont), systemFontOfSize: 16.0_f64, weight: 0.35_f64];
            let _: () = msg_send![title_label, setFont: font];
            let _: () = msg_send![title_label, setLineBreakMode: 4_isize];
        }
        let _: () = msg_send![
            title_button,
            setContentCompressionResistancePriority: 749.0_f32,
            forAxis: 0_isize
        ];
        let _: () = msg_send![
            title_button,
            addTarget: target,
            action: sel!(flowTopBarTitle:),
            forControlEvents: CONTROL_EVENT_TOUCH_UP_INSIDE
        ];

        let _: () = msg_send![left_stack, addArrangedSubview: left_button];
        let _: () = msg_send![left_stack, addArrangedSubview: title_button];
        let _: () = msg_send![left_content, addSubview: left_stack];
        let ls_t: *mut AnyObject = msg_send![left_stack, topAnchor];
        let ls_b: *mut AnyObject = msg_send![left_stack, bottomAnchor];
        let ls_l: *mut AnyObject = msg_send![left_stack, leadingAnchor];
        let ls_r: *mut AnyObject = msg_send![left_stack, trailingAnchor];
        let lc_t: *mut AnyObject = msg_send![left_content, topAnchor];
        let lc_b: *mut AnyObject = msg_send![left_content, bottomAnchor];
        let lc_l: *mut AnyObject = msg_send![left_content, leadingAnchor];
        let lc_r: *mut AnyObject = msg_send![left_content, trailingAnchor];
        let c_lst: *mut AnyObject = msg_send![ls_t, constraintEqualToAnchor: lc_t];
        let c_lsb: *mut AnyObject = msg_send![ls_b, constraintEqualToAnchor: lc_b];
        let c_lsl: Option<Retained<AnyObject>> =
            msg_send![ls_l, constraintEqualToAnchor: lc_l, constant: 6.0_f64];
        let c_lsr: Option<Retained<AnyObject>> =
            msg_send![ls_r, constraintEqualToAnchor: lc_r, constant: -14.0_f64];
        let left_stack_leading = Retained::into_raw(c_lsl?);
        let left_stack_trailing = Retained::into_raw(c_lsr?);
        for c in [c_lst, c_lsb, left_stack_leading, left_stack_trailing] {
            let _: () = msg_send![c, setActive: Bool::YES];
        }

        // --- Right glass pill group (Search, Notifications + badge, Settings, Profile) ---
        let right_pill = create_glass_view(true, true, BAR_HEIGHT_PT / 2.0)?;
        let right_content: *mut AnyObject = msg_send![right_pill, contentView];

        let right_stack_alloc: Allocated<AnyObject> = msg_send![class!(UIStackView), alloc];
        let right_stack: Option<Retained<AnyObject>> = msg_send![right_stack_alloc, init];
        let right_stack = Retained::into_raw(right_stack?);
        let _: () = msg_send![right_stack, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![right_stack, setAxis: 0_isize];
        let _: () = msg_send![right_stack, setAlignment: 3_isize];
        let _: () = msg_send![right_stack, setSpacing: 0.0_f64];

        let search_button = make_icon_button(
            "magnifyingglass",
            17.0,
            target,
            sel!(flowTopBarSearch:),
            40.0,
        );
        let bell_button = make_icon_button(
            "bell",
            17.0,
            target,
            sel!(flowTopBarNotifications:),
            40.0,
        );
        let settings_button = make_icon_button(
            "gearshape",
            17.0,
            target,
            sel!(flowTopBarSettings:),
            40.0,
        );
        let profile_button = make_icon_button(
            "person.crop.circle",
            18.5,
            target,
            sel!(flowTopBarProfile:),
            40.0,
        );

        // Unread notification dot anchored to top-right of the bell button.
        let badge_alloc: Allocated<AnyObject> = msg_send![class!(UIView), alloc];
        let badge: Option<Retained<AnyObject>> = msg_send![badge_alloc, init];
        let bell_badge = Retained::into_raw(badge?);
        let _: () = msg_send![bell_badge, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![bell_badge, setUserInteractionEnabled: Bool::NO];
        let red: *mut AnyObject = msg_send![class!(UIColor), systemRedColor];
        let _: () = msg_send![bell_badge, setBackgroundColor: red];
        let badge_layer: *mut AnyObject = msg_send![bell_badge, layer];
        let _: () = msg_send![badge_layer, setCornerRadius: 4.0_f64];
        let _: () = msg_send![bell_badge, setHidden: Bool::YES];
        let _: () = msg_send![bell_button, addSubview: bell_badge];

        let bw: *mut AnyObject = msg_send![bell_badge, widthAnchor];
        let bh: *mut AnyObject = msg_send![bell_badge, heightAnchor];
        let bt: *mut AnyObject = msg_send![bell_badge, topAnchor];
        let br: *mut AnyObject = msg_send![bell_badge, trailingAnchor];
        let bell_t: *mut AnyObject = msg_send![bell_button, topAnchor];
        let bell_r: *mut AnyObject = msg_send![bell_button, trailingAnchor];
        let c_bw: *mut AnyObject = msg_send![bw, constraintEqualToConstant: 8.0_f64];
        let c_bh: *mut AnyObject = msg_send![bh, constraintEqualToConstant: 8.0_f64];
        let c_bt: *mut AnyObject = msg_send![bt, constraintEqualToAnchor: bell_t, constant: 9.0_f64];
        let c_br: *mut AnyObject = msg_send![br, constraintEqualToAnchor: bell_r, constant: -8.0_f64];
        for c in [c_bw, c_bh, c_bt, c_br] {
            let _: () = msg_send![c, setActive: Bool::YES];
        }

        for btn in [search_button, bell_button, settings_button, profile_button] {
            let _: () = msg_send![right_stack, addArrangedSubview: btn];
        }
        let _: () = msg_send![right_content, addSubview: right_stack];
        pin_edges(right_stack, right_content, 0.0, 6.0, 0.0, 6.0);

        // --- Search mode: glass search pill + cancel pill ---
        let search_pill = create_glass_view(true, true, BAR_HEIGHT_PT / 2.0)?;
        let search_content: *mut AnyObject = msg_send![search_pill, contentView];

        let icon_alloc: Allocated<AnyObject> = msg_send![class!(UIImageView), alloc];
        let icon_view: Option<Retained<AnyObject>> = msg_send![icon_alloc, init];
        let icon_view = Retained::into_raw(icon_view?);
        let _: () = msg_send![icon_view, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![icon_view, setContentMode: 1_isize];
        let search_glyph = sf_symbol_sized("magnifyingglass", 16.0, 5);
        if !search_glyph.is_null() {
            let _: () = msg_send![icon_view, setImage: search_glyph];
        }
        let sec_label: *mut AnyObject = msg_send![class!(UIColor), secondaryLabelColor];
        let _: () = msg_send![icon_view, setTintColor: sec_label];

        let field_alloc: Allocated<AnyObject> = msg_send![class!(UITextField), alloc];
        let field: Option<Retained<AnyObject>> = msg_send![field_alloc, init];
        let search_field = Retained::into_raw(field?);
        let _: () = msg_send![search_field, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![search_field, setBorderStyle: 0_isize];
        let _: () = msg_send![search_field, setReturnKeyType: 6_isize]; // UIReturnKeySearch
        let _: () = msg_send![search_field, setClearButtonMode: 1_isize]; // WhileEditing
        let _: () = msg_send![search_field, setAutocapitalizationType: 0_isize];
        let field_font: *mut AnyObject = msg_send![class!(UIFont), systemFontOfSize: 16.0_f64];
        let _: () = msg_send![search_field, setFont: field_font];
        let _: () = msg_send![search_field, setTextColor: label_color];
        let _: () = msg_send![
            search_field,
            addTarget: target,
            action: sel!(flowTopBarSearchChanged:),
            forControlEvents: CONTROL_EVENT_EDITING_CHANGED
        ];
        let _: () = msg_send![
            search_field,
            addTarget: target,
            action: sel!(flowTopBarSearchSubmitted:),
            forControlEvents: CONTROL_EVENT_EDITING_DID_END_ON_EXIT
        ];

        let _: () = msg_send![search_content, addSubview: icon_view];
        let _: () = msg_send![search_content, addSubview: search_field];

        // Layout inside search_pill: [14pt] [18pt icon] [8pt] [UITextField] [12pt]
        let iv_l: *mut AnyObject = msg_send![icon_view, leadingAnchor];
        let iv_cy: *mut AnyObject = msg_send![icon_view, centerYAnchor];
        let iv_w: *mut AnyObject = msg_send![icon_view, widthAnchor];
        let iv_h: *mut AnyObject = msg_send![icon_view, heightAnchor];
        let sc_l: *mut AnyObject = msg_send![search_content, leadingAnchor];
        let sc_cy: *mut AnyObject = msg_send![search_content, centerYAnchor];
        let sc_r: *mut AnyObject = msg_send![search_content, trailingAnchor];
        let sc_t: *mut AnyObject = msg_send![search_content, topAnchor];
        let sc_b: *mut AnyObject = msg_send![search_content, bottomAnchor];
        let iv_r: *mut AnyObject = msg_send![icon_view, trailingAnchor];
        let sf_l: *mut AnyObject = msg_send![search_field, leadingAnchor];
        let sf_r: *mut AnyObject = msg_send![search_field, trailingAnchor];
        let sf_t: *mut AnyObject = msg_send![search_field, topAnchor];
        let sf_b: *mut AnyObject = msg_send![search_field, bottomAnchor];

        let c1: *mut AnyObject = msg_send![iv_l, constraintEqualToAnchor: sc_l, constant: 14.0_f64];
        let c2: *mut AnyObject = msg_send![iv_cy, constraintEqualToAnchor: sc_cy];
        let c3: *mut AnyObject = msg_send![iv_w, constraintEqualToConstant: 18.0_f64];
        let c4: *mut AnyObject = msg_send![iv_h, constraintEqualToConstant: 18.0_f64];
        let c5: *mut AnyObject = msg_send![sf_l, constraintEqualToAnchor: iv_r, constant: 8.0_f64];
        let c6: *mut AnyObject = msg_send![sf_r, constraintEqualToAnchor: sc_r, constant: -10.0_f64];
        let c7: *mut AnyObject = msg_send![sf_t, constraintEqualToAnchor: sc_t];
        let c8: *mut AnyObject = msg_send![sf_b, constraintEqualToAnchor: sc_b];
        for c in [c1, c2, c3, c4, c5, c6, c7, c8] {
            let _: () = msg_send![c, setActive: Bool::YES];
        }

        let cancel_pill = create_glass_view(true, true, BAR_HEIGHT_PT / 2.0)?;
        let cancel_content: *mut AnyObject = msg_send![cancel_pill, contentView];
        let cancel_button = make_icon_button(
            "xmark",
            16.5,
            target,
            sel!(flowTopBarSearchCancel:),
            BAR_HEIGHT_PT,
        );
        let _: () = msg_send![cancel_content, addSubview: cancel_button];
        pin_edges(cancel_button, cancel_content, 0.0, 0.0, 0.0, 0.0);

        // Start search pills hidden.
        let _: () = msg_send![search_pill, setHidden: Bool::YES];
        let _: () = msg_send![search_pill, setAlpha: 0.0_f64];
        let _: () = msg_send![cancel_pill, setHidden: Bool::YES];
        let _: () = msg_send![cancel_pill, setAlpha: 0.0_f64];

        // Mount all pills inside the UIGlassContainerEffect view's contentView.
        for pill in [left_pill, right_pill, search_pill, cancel_pill] {
            let _: () = msg_send![container_content, addSubview: pill];
            let ph: *mut AnyObject = msg_send![pill, heightAnchor];
            let ch: *mut AnyObject = msg_send![ph, constraintEqualToConstant: BAR_HEIGHT_PT];
            let _: () = msg_send![ch, setActive: Bool::YES];
        }

        let cc_l: *mut AnyObject = msg_send![container_content, leadingAnchor];
        let cc_r: *mut AnyObject = msg_send![container_content, trailingAnchor];
        let cc_cy: *mut AnyObject = msg_send![container_content, centerYAnchor];

        // Left pill pinned leading, right pill pinned trailing, never colliding (min 8pt gap).
        let lp_l: *mut AnyObject = msg_send![left_pill, leadingAnchor];
        let lp_r: *mut AnyObject = msg_send![left_pill, trailingAnchor];
        let lp_cy: *mut AnyObject = msg_send![left_pill, centerYAnchor];
        let rp_l: *mut AnyObject = msg_send![right_pill, leadingAnchor];
        let rp_r: *mut AnyObject = msg_send![right_pill, trailingAnchor];
        let rp_cy: *mut AnyObject = msg_send![right_pill, centerYAnchor];

        let cl1: *mut AnyObject = msg_send![lp_l, constraintEqualToAnchor: cc_l];
        let cl2: *mut AnyObject = msg_send![lp_cy, constraintEqualToAnchor: cc_cy];
        let cr1: *mut AnyObject = msg_send![rp_r, constraintEqualToAnchor: cc_r];
        let cr2: *mut AnyObject = msg_send![rp_cy, constraintEqualToAnchor: cc_cy];
        let cgap: *mut AnyObject =
            msg_send![lp_r, constraintLessThanOrEqualToAnchor: rp_l, constant: -8.0_f64];

        // Search pill + cancel pill layout.
        let sp_l: *mut AnyObject = msg_send![search_pill, leadingAnchor];
        let sp_r: *mut AnyObject = msg_send![search_pill, trailingAnchor];
        let sp_cy: *mut AnyObject = msg_send![search_pill, centerYAnchor];
        let cp_l: *mut AnyObject = msg_send![cancel_pill, leadingAnchor];
        let cp_r: *mut AnyObject = msg_send![cancel_pill, trailingAnchor];
        let cp_cy: *mut AnyObject = msg_send![cancel_pill, centerYAnchor];
        let cp_w: *mut AnyObject = msg_send![cancel_pill, widthAnchor];

        let cs1: *mut AnyObject = msg_send![sp_l, constraintEqualToAnchor: cc_l];
        let cs2: *mut AnyObject = msg_send![sp_cy, constraintEqualToAnchor: cc_cy];
        let cs3: *mut AnyObject = msg_send![cp_r, constraintEqualToAnchor: cc_r];
        let cs4: *mut AnyObject = msg_send![cp_cy, constraintEqualToAnchor: cc_cy];
        let cs5: *mut AnyObject = msg_send![cp_w, constraintEqualToConstant: BAR_HEIGHT_PT];
        let cs6: *mut AnyObject = msg_send![sp_r, constraintEqualToAnchor: cp_l, constant: -8.0_f64];

        for c in [cl1, cl2, cr1, cr2, cgap, cs1, cs2, cs3, cs4, cs5, cs6] {
            let _: () = msg_send![c, setActive: Bool::YES];
        }

        // Soft non-interactive gradient scrim behind the status bar / Dynamic Island so the clock
        // and battery remain crisp over bright thumbnails scrolling underneath.
        let scrim_alloc: Allocated<AnyObject> = msg_send![status_bar_scrim_class(), alloc];
        let scrim_obj: Option<Retained<AnyObject>> = msg_send![scrim_alloc, init];
        let scrim = Retained::into_raw(scrim_obj?);
        let _: () = msg_send![scrim, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        let _: () = msg_send![scrim, setUserInteractionEnabled: Bool::NO];
        let _: () = msg_send![scrim, setAlpha: 0.0_f64];
        let _: () = msg_send![scrim, setHidden: Bool::YES];
        let _: () = msg_send![root_view, addSubview: scrim];

        let safe_guide: *mut AnyObject = msg_send![root_view, safeAreaLayoutGuide];
        let safe_top: *mut AnyObject = msg_send![safe_guide, topAnchor];
        let safe_leading: *mut AnyObject = msg_send![safe_guide, leadingAnchor];
        let safe_trailing: *mut AnyObject = msg_send![safe_guide, trailingAnchor];

        let root_top: *mut AnyObject = msg_send![root_view, topAnchor];
        let root_leading: *mut AnyObject = msg_send![root_view, leadingAnchor];
        let root_trailing: *mut AnyObject = msg_send![root_view, trailingAnchor];
        let sc_t: *mut AnyObject = msg_send![scrim, topAnchor];
        let sc_l: *mut AnyObject = msg_send![scrim, leadingAnchor];
        let sc_r: *mut AnyObject = msg_send![scrim, trailingAnchor];
        let sc_b: *mut AnyObject = msg_send![scrim, bottomAnchor];
        let cs_t: *mut AnyObject = msg_send![sc_t, constraintEqualToAnchor: root_top];
        let cs_l: *mut AnyObject = msg_send![sc_l, constraintEqualToAnchor: root_leading];
        let cs_r: *mut AnyObject = msg_send![sc_r, constraintEqualToAnchor: root_trailing];
        let cs_b: *mut AnyObject =
            msg_send![sc_b, constraintEqualToAnchor: safe_top, constant: 40.0_f64];
        for c in [cs_t, cs_l, cs_r, cs_b] {
            let _: () = msg_send![c, setActive: Bool::YES];
        }

        // Start hidden until configured.
        let _: () = msg_send![container, setAlpha: 0.0_f64];
        let _: () = msg_send![container, setHidden: Bool::YES];
        let _: () = msg_send![container, setUserInteractionEnabled: Bool::NO];
        let _: () = msg_send![root_view, addSubview: container];

        let c_t: *mut AnyObject = msg_send![container, topAnchor];
        let c_l: *mut AnyObject = msg_send![container, leadingAnchor];
        let c_r: *mut AnyObject = msg_send![container, trailingAnchor];
        let c_h: *mut AnyObject = msg_send![container, heightAnchor];

        let top_c: Option<Retained<AnyObject>> =
            msg_send![c_t, constraintEqualToAnchor: safe_top, constant: HIDE_OFFSET_PT];
        let lead_c: Option<Retained<AnyObject>> =
            msg_send![c_l, constraintEqualToAnchor: safe_leading, constant: SIDE_MARGIN_PT];
        let trail_c: *mut AnyObject =
            msg_send![c_r, constraintEqualToAnchor: safe_trailing, constant: -SIDE_MARGIN_PT];
        let height_c: *mut AnyObject = msg_send![c_h, constraintEqualToConstant: BAR_HEIGHT_PT];

        let top_constraint = Retained::into_raw(top_c?);
        let leading_constraint = Retained::into_raw(lead_c?);
        let _: () = msg_send![top_constraint, setActive: Bool::YES];
        let _: () = msg_send![leading_constraint, setActive: Bool::YES];
        let _: () = msg_send![trail_c, setActive: Bool::YES];
        let _: () = msg_send![height_c, setActive: Bool::YES];

        let boxed = Box::into_raw(Box::new(TopBarViews {
            scrim,
            container,
            target,
            top_constraint,
            leading_constraint,
            left_pill,
            left_button,
            left_button_width,
            left_stack_leading,
            left_stack_trailing,
            title_button,
            right_pill,
            search_button,
            bell_button,
            bell_badge,
            settings_button,
            profile_button,
            search_pill,
            search_field,
            cancel_pill,
        }));
        VIEWS.store(boxed, Ordering::Release);
        let _: () = msg_send![root_view, layoutIfNeeded];
        Some((&*boxed, root_view))
    }
}

/// Takes the glass off the left pill for the logo and name, or puts it back around a back button.
unsafe fn apply_left_style(views: &TopBarViews, plain: bool) {
    if LEFT_PLAIN.swap(plain, Ordering::AcqRel) == plain {
        return;
    }
    unsafe {
        let effect = if plain { std::ptr::null_mut() } else { glass_effect(true) };
        let _: () = msg_send![views.left_pill, setEffect: effect];
        let title_label: *mut AnyObject = msg_send![views.title_button, titleLabel];
        // UIFontWeightBold = 0.4, and the pill's own size and weight otherwise.
        let (size, weight) = if plain { (21.0_f64, 0.4_f64) } else { (16.0_f64, 0.35_f64) };
        let font: *mut AnyObject = msg_send![class!(UIFont), systemFontOfSize: size, weight: weight];
        let _: () = msg_send![title_label, setFont: font];
    }
}

unsafe fn apply_appearance(views: &TopBarViews, dark: bool, accent_hex: Option<&str>) {
    unsafe {
        let style: isize = if dark { 2 } else { 1 };
        let _: () = msg_send![views.container, setOverrideUserInterfaceStyle: style];

        // The logo is drawn in the accent, so a theme change redraws the one on show.
        let logo: *mut AnyObject = msg_send![views.title_button, imageForState: 0_usize];
        if !logo.is_null() {
            let logo = brand_logo(accent_hex, LOGO_HEIGHT_PT);
            let _: () = msg_send![views.title_button, setImage: logo, forState: 0_usize];
        }

        // Update the status-bar edge scrim gradient for dark/light polarity so scrolled chips and
        // thumbnails fade cleanly behind the status bar / Dynamic Island instead of colliding with
        // the clock and battery icons.
        let grad_layer: *mut AnyObject = msg_send![views.scrim, layer];
        if !grad_layer.is_null() {
            let top_col: *mut AnyObject = if dark {
                msg_send![class!(UIColor), colorWithWhite: 0.0_f64, alpha: 0.98_f64]
            } else {
                msg_send![class!(UIColor), colorWithWhite: 1.0_f64, alpha: 0.98_f64]
            };
            let mid_col: *mut AnyObject = if dark {
                msg_send![class!(UIColor), colorWithWhite: 0.0_f64, alpha: 0.86_f64]
            } else {
                msg_send![class!(UIColor), colorWithWhite: 1.0_f64, alpha: 0.88_f64]
            };
            let bot_col: *mut AnyObject = if dark {
                msg_send![class!(UIColor), colorWithWhite: 0.0_f64, alpha: 0.0_f64]
            } else {
                msg_send![class!(UIColor), colorWithWhite: 1.0_f64, alpha: 0.0_f64]
            };
            let cg_top: *const CGColor = msg_send![top_col, CGColor];
            let cg_mid: *const CGColor = msg_send![mid_col, CGColor];
            let cg_bot: *const CGColor = msg_send![bot_col, CGColor];
            let colors: *mut AnyObject = msg_send![class!(NSMutableArray), arrayWithCapacity: 3_usize];
            if !cg_top.is_null() && !cg_mid.is_null() && !cg_bot.is_null() && !colors.is_null() {
                let _: () = msg_send![colors, addObject: cg_top as *mut AnyObject];
                let _: () = msg_send![colors, addObject: cg_mid as *mut AnyObject];
                let _: () = msg_send![colors, addObject: cg_bot as *mut AnyObject];
                let _: () = msg_send![grad_layer, setColors: colors];
                let locs: *mut AnyObject = msg_send![class!(NSMutableArray), arrayWithCapacity: 3_usize];
                let l0: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: 0.0_f64];
                let l1: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: 0.58_f64];
                let l2: *mut AnyObject = msg_send![class!(NSNumber), numberWithDouble: 1.0_f64];
                if !locs.is_null() && !l0.is_null() && !l1.is_null() && !l2.is_null() {
                    let _: () = msg_send![locs, addObject: l0];
                    let _: () = msg_send![locs, addObject: l1];
                    let _: () = msg_send![locs, addObject: l2];
                    let _: () = msg_send![grad_layer, setLocations: locs];
                }
            }
        }

        // Subtle contrast tint on the glass search pill so text stays crisp over bright thumbnails.
        let search_effect: *mut AnyObject = msg_send![views.search_pill, effect];
        if !search_effect.is_null() {
            let responds: Bool = msg_send![search_effect, respondsToSelector: sel!(setTintColor:)];
            if responds.as_bool() {
                let tint: *mut AnyObject = if dark {
                    msg_send![class!(UIColor), colorWithWhite: 0.08_f64, alpha: 0.35_f64]
                } else {
                    msg_send![class!(UIColor), colorWithWhite: 0.96_f64, alpha: 0.45_f64]
                };
                let _: () = msg_send![search_effect, setTintColor: tint];
                let _: () = msg_send![views.search_pill, setEffect: search_effect];
            }
        }

        if let Some(hex) = accent_hex {
            let color = uicolor_from_hex(hex);
            if !color.is_null() {
                let _: () = msg_send![views.search_field, setTintColor: color];
            }
        }
    }
}

unsafe fn apply_search_mode(
    views: &TopBarViews,
    searching: bool,
    query: Option<&str>,
    placeholder: Option<&str>,
    animated: bool,
) {
    let was_searching = LAST_SEARCHING.swap(searching, Ordering::AcqRel);
    unsafe {
        if let Some(ph) = placeholder {
            let ns_ph = ns_string(ph);
            let _: () = msg_send![views.search_field, setPlaceholder: ns_ph];
        }
        if let Some(q) = query {
            let current_ns: *mut AnyObject = msg_send![views.search_field, text];
            let current = rust_string(current_ns);
            if current != q {
                let ns_q = ns_string(q);
                let _: () = msg_send![views.search_field, setText: ns_q];
            }
        }

        if searching {
            let _: () = msg_send![views.search_pill, setHidden: Bool::NO];
            let _: () = msg_send![views.cancel_pill, setHidden: Bool::NO];
        } else {
            let _: () = msg_send![views.left_pill, setHidden: Bool::NO];
            let _: () = msg_send![views.right_pill, setHidden: Bool::NO];
            if was_searching {
                let _: Bool = msg_send![views.search_field, resignFirstResponder];
            }
        }

        let left_addr = views.left_pill as usize;
        let right_addr = views.right_pill as usize;
        let search_addr = views.search_pill as usize;
        let cancel_addr = views.cancel_pill as usize;
        let field_addr = views.search_field as usize;

        if !animated || was_searching == searching {
            let normal_a = if searching { 0.0_f64 } else { 1.0_f64 };
            let search_a = if searching { 1.0_f64 } else { 0.0_f64 };
            let _: () = msg_send![views.left_pill, setAlpha: normal_a];
            let _: () = msg_send![views.right_pill, setAlpha: normal_a];
            let _: () = msg_send![views.left_pill, setHidden: Bool::new(searching)];
            let _: () = msg_send![views.right_pill, setHidden: Bool::new(searching)];
            let _: () = msg_send![views.search_pill, setAlpha: search_a];
            let _: () = msg_send![views.cancel_pill, setAlpha: search_a];
            let _: () = msg_send![views.search_pill, setHidden: Bool::new(!searching)];
            let _: () = msg_send![views.cancel_pill, setHidden: Bool::new(!searching)];
            if searching && !was_searching {
                let _: Bool = msg_send![views.search_field, becomeFirstResponder];
                let nil: *mut AnyObject = std::ptr::null_mut();
                let _: () = msg_send![views.search_field, selectAll: nil];
            }
            return;
        }

        let animations = RcBlock::new(move || {
            let normal_a = if searching { 0.0_f64 } else { 1.0_f64 };
            let search_a = if searching { 1.0_f64 } else { 0.0_f64 };
            let _: () = msg_send![left_addr as *mut AnyObject, setAlpha: normal_a];
            let _: () = msg_send![right_addr as *mut AnyObject, setAlpha: normal_a];
            let _: () = msg_send![search_addr as *mut AnyObject, setAlpha: search_a];
            let _: () = msg_send![cancel_addr as *mut AnyObject, setAlpha: search_a];
        });
        let completion = RcBlock::new(move |_finished: Bool| {
            let now_searching = LAST_SEARCHING.load(Ordering::Acquire);
            let _: () = msg_send![left_addr as *mut AnyObject, setHidden: Bool::new(now_searching)];
            let _: () = msg_send![right_addr as *mut AnyObject, setHidden: Bool::new(now_searching)];
            let _: () =
                msg_send![search_addr as *mut AnyObject, setHidden: Bool::new(!now_searching)];
            let _: () =
                msg_send![cancel_addr as *mut AnyObject, setHidden: Bool::new(!now_searching)];
            if now_searching {
                let field = field_addr as *mut AnyObject;
                let _: Bool = msg_send![field, becomeFirstResponder];
                let nil: *mut AnyObject = std::ptr::null_mut();
                let _: () = msg_send![field, selectAll: nil];
            }
        });

        let _: () = msg_send![
            class!(UIView),
            animateWithDuration: 0.28_f64,
            delay: 0.0_f64,
            usingSpringWithDamping: 0.9_f64,
            initialSpringVelocity: 0.0_f64,
            options: ANIMATION_OPTIONS,
            animations: &*animations,
            completion: &*completion
        ];
    }
}

unsafe fn apply_visibility(
    views: &TopBarViews,
    root_view: *mut AnyObject,
    visible: bool,
    animated: bool,
    page_shift: f64,
) {
    let was_visible = LAST_VISIBLE.swap(visible, Ordering::AcqRel);
    let generation = VISIBILITY_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    let target_constant = if visible { TOP_MARGIN_PT } else { HIDE_OFFSET_PT };
    let target_alpha = if visible { 1.0_f64 } else { 0.0_f64 };

    unsafe {
        if visible {
            let _: () = msg_send![views.scrim, setHidden: Bool::NO];
            let _: () = msg_send![views.container, setHidden: Bool::NO];
            let _: () = msg_send![views.container, setUserInteractionEnabled: Bool::YES];
        } else {
            let _: () = msg_send![views.container, setUserInteractionEnabled: Bool::NO];
            let _: Bool = msg_send![views.search_field, resignFirstResponder];
        }

        let resting = CGAffineTransform::moved_sideways(0.0);
        if !animated || was_visible == visible {
            let _: () = msg_send![views.container, setTransform: resting];
            let _: () = msg_send![views.top_constraint, setConstant: target_constant];
            let _: () = msg_send![views.scrim, setAlpha: target_alpha];
            let _: () = msg_send![views.scrim, setHidden: Bool::new(!visible)];
            let _: () = msg_send![views.container, setAlpha: target_alpha];
            let _: () = msg_send![views.container, setHidden: Bool::new(!visible)];
            let _: () = msg_send![root_view, layoutIfNeeded];
            return;
        }

        let scrim_addr = views.scrim as usize;
        let container_addr = views.container as usize;
        let root_addr = root_view as usize;

        if page_shift != 0.0 {
            let constraint_addr = views.top_constraint as usize;
            let away = CGAffineTransform::moved_sideways(page_shift);
            if visible {
                let _: () = msg_send![views.top_constraint, setConstant: target_constant];
                let _: () = msg_send![root_view, layoutIfNeeded];
                let _: () = msg_send![views.container, setTransform: away];
            }
            let target = if visible { resting } else { away };
            let slide = RcBlock::new(move || {
                let _: () = msg_send![container_addr as *mut AnyObject, setTransform: target];
            });
            let fade = RcBlock::new(move || {
                let _: () = msg_send![scrim_addr as *mut AnyObject, setAlpha: target_alpha];
                let _: () = msg_send![container_addr as *mut AnyObject, setAlpha: target_alpha];
            });
            let completion = RcBlock::new(move |_finished: Bool| {
                if !visible && VISIBILITY_GEN.load(Ordering::Acquire) == generation {
                    let _: () = msg_send![scrim_addr as *mut AnyObject, setHidden: Bool::YES];
                    let _: () = msg_send![container_addr as *mut AnyObject, setHidden: Bool::YES];
                    let _: () = msg_send![container_addr as *mut AnyObject, setTransform: resting];
                    let _: () = msg_send![constraint_addr as *mut AnyObject, setConstant: target_constant];
                }
            });
            let fade_delay = if visible { PAGE_PUSH_SECONDS - PAGE_PUSH_FADE_SECONDS } else { 0.0 };
            let _: () = msg_send![
                class!(UIView),
                animateWithDuration: PAGE_PUSH_FADE_SECONDS,
                delay: fade_delay,
                options: ANIMATION_OPTIONS,
                animations: &*fade,
                completion: std::ptr::null_mut::<AnyObject>()
            ];
            let _: () = msg_send![
                class!(UIView),
                animateWithDuration: PAGE_PUSH_SECONDS,
                delay: 0.0_f64,
                options: ANIMATION_OPTIONS,
                animations: &*slide,
                completion: &*completion
            ];
            return;
        }

        let _: () = msg_send![views.container, setTransform: resting];
        let _: () = msg_send![views.top_constraint, setConstant: target_constant];

        let animations = RcBlock::new(move || {
            let _: () = msg_send![scrim_addr as *mut AnyObject, setAlpha: target_alpha];
            let _: () = msg_send![container_addr as *mut AnyObject, setAlpha: target_alpha];
            let _: () = msg_send![root_addr as *mut AnyObject, layoutIfNeeded];
        });
        let completion = RcBlock::new(move |_finished: Bool| {
            if !visible && VISIBILITY_GEN.load(Ordering::Acquire) == generation {
                let _: () = msg_send![scrim_addr as *mut AnyObject, setHidden: Bool::YES];
                let _: () = msg_send![container_addr as *mut AnyObject, setHidden: Bool::YES];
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
    }
}

unsafe fn measure_metrics(root_view: *mut AnyObject) -> TopBarMetrics {
    unsafe {
        let insets: UIEdgeInsets = msg_send![root_view, safeAreaInsets];
        let safe_top = insets.top.max(0.0);
        TopBarMetrics {
            height: (safe_top + TOP_MARGIN_PT + BAR_HEIGHT_PT + BOTTOM_BREATHING_PT).round(),
            safe_top: safe_top.round(),
        }
    }
}

#[tauri::command]
pub async fn ios_glass_configure_top_bar(
    app: AppHandle,
    config: TopBarConfig,
) -> Result<TopBarMetrics, String> {
    let _ = APP.set(app.clone());
    on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let Some((views, root_view)) = ensure_top_bar() else {
            return TopBarMetrics {
                height: 0.0,
                safe_top: 0.0,
            };
        };

        // Keep the target pointer alive (referenced by UIControl targets).
        let _ = views.target;
        let _ = views.search_button;
        let _ = views.bell_button;
        let _ = views.profile_button;

        SHOW_BACK_STATE.store(config.show_back, Ordering::Release);
        let left_icon_name = if config.show_back {
            "chevron.left"
        } else {
            "line.3.horizontal"
        };
        let show_left_btn = config.show_back || config.show_menu;
        let _: () = msg_send![views.left_button, setHidden: Bool::new(!show_left_btn)];
        if show_left_btn {
            let glyph = sf_symbol_sized(left_icon_name, 17.0, 5);
            if !glyph.is_null() {
                let _: () = msg_send![views.left_button, setImage: glyph, forState: 0_usize];
            }
        }

        let has_title = !config.title.is_empty();
        let plain = config.show_logo && !show_left_btn;
        apply_left_style(views, plain);
        let _: () = msg_send![views.title_button, setHidden: Bool::new(!has_title)];
        if has_title {
            // Beside the logo the home page needs no name; VoiceOver still reads it.
            let logo_only = config.show_logo && config.title == APP_NAME;
            let ns_title = ns_string(if logo_only { "" } else { &config.title });
            let _: () = msg_send![views.title_button, setTitle: ns_title, forState: 0_usize];
            let ns_label = ns_string(&config.title);
            let _: () = msg_send![views.title_button, setAccessibilityLabel: ns_label];
            let logo = if config.show_logo {
                brand_logo(config.accent_hex.as_deref(), LOGO_HEIGHT_PT)
            } else {
                std::ptr::null_mut()
            };
            let _: () = msg_send![views.title_button, setImage: logo, forState: 0_usize];
            // The gap is taken from the button's right inset, so the title is never squeezed by it.
            let gap = if config.show_logo && !logo_only { LOGO_TITLE_GAP_PT } else { 0.0 };
            let title_insets = UIEdgeInsets { top: 0.0, left: gap, bottom: 0.0, right: -gap };
            let content_insets = UIEdgeInsets { top: 0.0, left: 0.0, bottom: 0.0, right: gap };
            let _: () = msg_send![views.title_button, setTitleEdgeInsets: title_insets];
            let _: () = msg_send![views.title_button, setContentEdgeInsets: content_insets];
        }

        // Keep an icon-only left pill (such as the Back chevron on Watch pages) a true 44x44 circle
        // instead of a stretched capsule with asymmetric padding.
        if has_title {
            let _: () = msg_send![views.left_button_width, setConstant: 38.0_f64];
            let (leading, trailing) = match (plain, show_left_btn) {
                (true, _) => (4.0_f64, 0.0_f64),
                (false, true) => (6.0, -14.0),
                (false, false) => (14.0, -14.0),
            };
            let _: () = msg_send![views.left_stack_leading, setConstant: leading];
            let _: () = msg_send![views.left_stack_trailing, setConstant: trailing];
        } else {
            let _: () = msg_send![views.left_button_width, setConstant: BAR_HEIGHT_PT];
            let _: () = msg_send![views.left_stack_leading, setConstant: 0.0_f64];
            let _: () = msg_send![views.left_stack_trailing, setConstant: 0.0_f64];
        }

        let _: () = msg_send![views.left_pill, setHidden: Bool::new(config.searching || (!show_left_btn && !has_title))];
        let _: () = msg_send![views.settings_button, setHidden: Bool::new(!config.show_settings)];
        let _: () = msg_send![views.bell_badge, setHidden: Bool::new(config.unread_count == 0)];

        let lead = SIDE_MARGIN_PT + config.leading_inset.max(0.0);
        let _: () = msg_send![views.leading_constraint, setConstant: lead];

        apply_appearance(views, config.dark, config.accent_hex.as_deref());
        apply_search_mode(
            views,
            config.searching,
            Some(&config.search_query),
            Some(&config.search_placeholder),
            config.animated,
        );
        apply_visibility(views, root_view, config.visible, config.animated, config.page_shift);
        let _: () = msg_send![root_view, layoutIfNeeded];
        measure_metrics(root_view)
    })
}

#[tauri::command]
pub async fn ios_glass_set_top_bar_visible(
    visible: bool,
    animated: bool,
) -> Result<(), String> {
    on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let ptr = VIEWS.load(Ordering::Acquire);
        if ptr.is_null() {
            return;
        }
        let root = root_view_controller();
        if root.is_null() {
            return;
        }
        let root_view: *mut AnyObject = msg_send![root, view];
        if root_view.is_null() {
            return;
        }
        apply_visibility(&*ptr, root_view, visible, animated, 0.0);
    })
}

#[tauri::command]
pub async fn ios_glass_set_top_bar_appearance(
    dark: bool,
    accent_hex: Option<String>,
) -> Result<(), String> {
    on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let ptr = VIEWS.load(Ordering::Acquire);
        if ptr.is_null() {
            return;
        }
        apply_appearance(&*ptr, dark, accent_hex.as_deref());
    })
}

#[tauri::command]
pub async fn ios_glass_set_search_mode(
    searching: bool,
    query: Option<String>,
    placeholder: Option<String>,
) -> Result<(), String> {
    on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let ptr = VIEWS.load(Ordering::Acquire);
        if ptr.is_null() {
            return;
        }
        apply_search_mode(
            &*ptr,
            searching,
            query.as_deref(),
            placeholder.as_deref(),
            true,
        );
    })
}

#[tauri::command]
pub async fn ios_glass_dismiss_keyboard() -> Result<(), String> {
    on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let ptr = VIEWS.load(Ordering::Acquire);
        if ptr.is_null() {
            return;
        }
        let views = &*ptr;
        let _: Bool = msg_send![views.search_field, resignFirstResponder];
    })
}

#[tauri::command]
pub async fn ios_glass_top_bar_metrics() -> Result<TopBarMetrics, String> {
    on_main_thread(MAIN_THREAD_TIMEOUT, move || unsafe {
        let root = root_view_controller();
        if root.is_null() {
            return TopBarMetrics {
                height: 0.0,
                safe_top: 0.0,
            };
        }
        let root_view: *mut AnyObject = msg_send![root, view];
        if root_view.is_null() {
            return TopBarMetrics {
                height: 0.0,
                safe_top: 0.0,
            };
        }
        measure_metrics(root_view)
    })
}

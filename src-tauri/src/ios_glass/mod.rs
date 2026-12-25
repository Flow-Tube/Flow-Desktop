//! Native iOS Liquid Glass UIKit chrome rendered over the `WKWebView`.
//!
//! Submodules:
//! - `tab_bar`: Native `UITabBar` (authentic iOS 26+ Liquid Glass capsule & sliding selection lens).
//! - `top_bar`: Native floating Liquid Glass Top Bar (`UIGlassContainerEffect` + interactive
//!   `UIGlassEffect` pills) and native `UITextField` search bar.
//! - `mini_player`: Native floating Liquid Glass Music Mini-Player bar above the tab bar.
//! - `player`: The full music player's glass controls, menu and bottom sheets.
//! - `menus`: The app's own menus (cards, profiles) and list sheets (notifications, playlists).
//! - `menu`: Native `UIAlertController` action sheets (Liquid Glass on iOS 26+, popover-safe on iPad).
//!
//! Only compiled for iOS, and wired into `lib.rs` by `ios-liquid-glass.py`.

pub mod menu;
pub mod menus;
pub mod mini_player;
pub mod player;
pub mod tab_bar;
pub mod top_bar;

use std::ffi::{CStr, CString, c_char};
use std::sync::OnceLock;
use std::time::Duration;

use objc2::encode::{Encode, Encoding};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};

#[link(name = "UIKit", kind = "framework")]
#[link(name = "Foundation", kind = "framework")]
#[link(name = "QuartzCore", kind = "framework")]
unsafe extern "C" {}

pub(crate) const MAIN_THREAD_TIMEOUT: Duration = Duration::from_secs(3);
/// `UIViewAnimationOptionAllowUserInteraction | UIViewAnimationOptionBeginFromCurrentState`.
pub(crate) const ANIMATION_OPTIONS: usize = (1 << 1) | (1 << 2);
/// `UIControlEventTouchUpInside`.
pub(crate) const CONTROL_EVENT_TOUCH_UP_INSIDE: usize = 1 << 6;
/// `UIControlEventEditingChanged`.
pub(crate) const CONTROL_EVENT_EDITING_CHANGED: usize = 1 << 17;
/// `UIControlEventEditingDidEndOnExit`.
pub(crate) const CONTROL_EVENT_EDITING_DID_END_ON_EXIT: usize = 1 << 19;

#[repr(C)]
#[derive(Clone, Copy)]
pub(crate) struct CGPoint {
    pub x: f64,
    pub y: f64,
}
// SAFETY: matches CoreGraphics' `CGPoint` on 64-bit iOS.
unsafe impl Encode for CGPoint {
    const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
pub(crate) struct CGSize {
    pub width: f64,
    pub height: f64,
}
// SAFETY: matches CoreGraphics' `CGSize` on 64-bit iOS.
unsafe impl Encode for CGSize {
    const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
pub(crate) struct CGRect {
    pub origin: CGPoint,
    pub size: CGSize,
}
// SAFETY: matches CoreGraphics' `CGRect` on 64-bit iOS.
unsafe impl Encode for CGRect {
    const ENCODING: Encoding = Encoding::Struct("CGRect", &[CGPoint::ENCODING, CGSize::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
pub(crate) struct CGAffineTransform {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub tx: f64,
    pub ty: f64,
}
// SAFETY: matches CoreGraphics' `CGAffineTransform` on 64-bit iOS.
unsafe impl Encode for CGAffineTransform {
    const ENCODING: Encoding = Encoding::Struct(
        "CGAffineTransform",
        &[f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING],
    );
}

impl CGAffineTransform {
    pub const fn moved_sideways(tx: f64) -> Self {
        Self { a: 1.0, b: 0.0, c: 0.0, d: 1.0, tx, ty: 0.0 }
    }
}

#[repr(C)]
#[derive(Clone, Copy)]
pub(crate) struct UIEdgeInsets {
    pub top: f64,
    pub left: f64,
    pub bottom: f64,
    pub right: f64,
}
// SAFETY: matches UIKit's `UIEdgeInsets` on 64-bit iOS.
unsafe impl Encode for UIEdgeInsets {
    const ENCODING: Encoding = Encoding::Struct(
        "UIEdgeInsets",
        &[f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING],
    );
}

pub(crate) fn has_liquid_glass() -> bool {
    AnyClass::get(c"UIGlassEffect").is_some()
}

pub(crate) unsafe fn ns_string(text: &str) -> *mut AnyObject {
    let Ok(c_str) = CString::new(text) else {
        return std::ptr::null_mut();
    };
    unsafe { msg_send![class!(NSString), stringWithUTF8String: c_str.as_ptr()] }
}

pub(crate) unsafe fn rust_string(string: *mut AnyObject) -> String {
    if string.is_null() {
        return String::new();
    }
    unsafe {
        let chars: *const c_char = msg_send![string, UTF8String];
        if chars.is_null() {
            return String::new();
        }
        CStr::from_ptr(chars).to_string_lossy().into_owned()
    }
}

pub(crate) unsafe fn sf_symbol(name: &str) -> *mut AnyObject {
    let ns_name = unsafe { ns_string(name) };
    if ns_name.is_null() {
        return std::ptr::null_mut();
    }
    unsafe { msg_send![class!(UIImage), systemImageNamed: ns_name] }
}

pub(crate) unsafe fn sf_symbol_sized(name: &str, point_size: f64, weight: isize) -> *mut AnyObject {
    let ns_name = unsafe { ns_string(name) };
    if ns_name.is_null() {
        return std::ptr::null_mut();
    }
    unsafe {
        let config: *mut AnyObject = msg_send![
            class!(UIImageSymbolConfiguration),
            configurationWithPointSize: point_size,
            weight: weight
        ];
        if config.is_null() {
            return msg_send![class!(UIImage), systemImageNamed: ns_name];
        }
        msg_send![class!(UIImage), systemImageNamed: ns_name, withConfiguration: config]
    }
}

pub(crate) fn parse_hex_rgb(hex: &str) -> Option<(f64, f64, f64)> {
    let trimmed = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    match trimmed.len() {
        6 => {
            let r = u8::from_str_radix(&trimmed[0..2], 16).ok()?;
            let g = u8::from_str_radix(&trimmed[2..4], 16).ok()?;
            let b = u8::from_str_radix(&trimmed[4..6], 16).ok()?;
            Some((f64::from(r) / 255.0, f64::from(g) / 255.0, f64::from(b) / 255.0))
        }
        3 => {
            let r = u8::from_str_radix(&trimmed[0..1], 16).ok()?;
            let g = u8::from_str_radix(&trimmed[1..2], 16).ok()?;
            let b = u8::from_str_radix(&trimmed[2..3], 16).ok()?;
            Some((
                f64::from(r * 17) / 255.0,
                f64::from(g * 17) / 255.0,
                f64::from(b * 17) / 255.0,
            ))
        }
        _ => None,
    }
}

pub(crate) unsafe fn uicolor_from_hex(hex: &str) -> *mut AnyObject {
    let Some((r, g, b)) = parse_hex_rgb(hex) else {
        return std::ptr::null_mut();
    };
    unsafe { msg_send![class!(UIColor), colorWithRed: r, green: g, blue: b, alpha: 1.0_f64] }
}

/// Applies `UICornerConfiguration` on iOS 26+ (authentic concentric/capsule Liquid Glass shape)
/// and falls back to `CALayer.cornerRadius` on iOS 15–18.
pub(crate) unsafe fn apply_glass_corners(view: *mut AnyObject, capsule: bool, radius: f64) {
    unsafe {
        if let Some(corner_cfg_cls) = AnyClass::get(c"UICornerConfiguration") {
            let responds: Bool = msg_send![view, respondsToSelector: sel!(setCornerConfiguration:)];
            if responds.as_bool() {
                let cfg: *mut AnyObject = if capsule {
                    msg_send![corner_cfg_cls, capsuleConfiguration]
                } else if let Some(corner_rad_cls) = AnyClass::get(c"UICornerRadius") {
                    let rad: *mut AnyObject = msg_send![corner_rad_cls, fixedRadius: radius];
                    msg_send![corner_cfg_cls, configurationWithRadius: rad]
                } else {
                    std::ptr::null_mut()
                };
                if !cfg.is_null() {
                    let _: () = msg_send![view, setCornerConfiguration: cfg];
                    return;
                }
            }
        }
        let layer: *mut AnyObject = msg_send![view, layer];
        let _: () = msg_send![layer, setCornerRadius: radius];
        let _: () = msg_send![layer, setMasksToBounds: Bool::YES];
    }
}

/// The regular Liquid Glass effect, or a `UIBlurEffectStyleSystemMaterial` blur on iOS 15–18.
pub(crate) unsafe fn glass_effect(interactive: bool) -> *mut AnyObject {
    unsafe {
        let Some(glass_cls) = AnyClass::get(c"UIGlassEffect") else {
            // UIBlurEffectStyleSystemMaterial = 8
            return msg_send![class!(UIBlurEffect), effectWithStyle: 8_isize];
        };
        // UIGlassEffectStyleRegular = 0
        let effect: *mut AnyObject = msg_send![glass_cls, effectWithStyle: 0_isize];
        if !effect.is_null() {
            let _: () = msg_send![effect, setInteractive: Bool::new(interactive)];
        }
        effect
    }
}

/// Creates a `UIVisualEffectView` backed by native iOS 26+ `UIGlassEffect` (with optional
/// interactive lensing/bounce) or a `UIBlurEffectStyleSystemMaterial` fallback on iOS 15–18.
/// Returns a `+1` retained raw pointer.
pub(crate) unsafe fn create_glass_view(
    interactive: bool,
    capsule: bool,
    corner_radius: f64,
) -> Option<*mut AnyObject> {
    unsafe {
        let effect = glass_effect(interactive);
        let alloc: Allocated<AnyObject> = msg_send![class!(UIVisualEffectView), alloc];
        let view: Option<Retained<AnyObject>> = msg_send![alloc, initWithEffect: effect];
        let view = Retained::into_raw(view?);
        let _: () = msg_send![view, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        apply_glass_corners(view, capsule, corner_radius);
        Some(view)
    }
}

extern "C-unwind" fn glass_container_point_inside(
    this: &AnyObject,
    _sel: Sel,
    point: CGPoint,
    event: *mut AnyObject,
) -> Bool {
    unsafe {
        let content_view: *mut AnyObject = msg_send![this, contentView];
        if content_view.is_null() {
            return Bool::NO;
        }
        let subviews: *mut AnyObject = msg_send![content_view, subviews];
        if subviews.is_null() {
            return Bool::NO;
        }
        let count: usize = msg_send![subviews, count];
        for i in 0..count {
            let sub: *mut AnyObject = msg_send![subviews, objectAtIndex: i];
            if sub.is_null() {
                continue;
            }
            let hidden: Bool = msg_send![sub, isHidden];
            let alpha: f64 = msg_send![sub, alpha];
            let interactive: Bool = msg_send![sub, isUserInteractionEnabled];
            if hidden.as_bool() || alpha <= 0.01 || !interactive.as_bool() {
                continue;
            }
            let converted: CGPoint = msg_send![this, convertPoint: point, toView: sub];
            let inside: Bool = msg_send![sub, pointInside: converted, withEvent: event];
            if inside.as_bool() {
                return Bool::YES;
            }
        }
        Bool::NO
    }
}

fn passthrough_glass_container_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder =
            ClassBuilder::new(c"FlowGlassContainerEffectView", class!(UIVisualEffectView))
                .expect("FlowGlassContainerEffectView class registration");
        builder.add_method(
            sel!(pointInside:withEvent:),
            glass_container_point_inside as extern "C-unwind" fn(_, _, _, _) -> Bool,
        );
        builder.register()
    })
}

/// Creates a pass-through `UIVisualEffectView` backed by `UIGlassContainerEffect` on iOS 26+
/// (so sibling glass pills render in a single combined glass pass and morph smoothly) while
/// letting touches in empty gaps fall through to the `WKWebView` underneath.
pub(crate) unsafe fn create_glass_container(spacing: f64) -> Option<*mut AnyObject> {
    unsafe {
        let effect: *mut AnyObject =
            if let Some(container_cls) = AnyClass::get(c"UIGlassContainerEffect") {
                let alloc_eff: Allocated<AnyObject> = msg_send![container_cls, alloc];
                let eff: Option<Retained<AnyObject>> = msg_send![alloc_eff, init];
                if let Some(eff) = eff {
                    let _: () = msg_send![&*eff, setSpacing: spacing];
                    // Autorelease or hand directly into initWithEffect (which retains it).
                    let raw = Retained::into_raw(eff);
                    let _: *mut AnyObject = msg_send![raw, autorelease];
                    raw
                } else {
                    std::ptr::null_mut()
                }
            } else {
                std::ptr::null_mut()
            };

        let cls = passthrough_glass_container_class();
        let alloc: Allocated<AnyObject> = msg_send![cls, alloc];
        let view: Option<Retained<AnyObject>> = msg_send![alloc, initWithEffect: effect];
        let view = Retained::into_raw(view?);
        let _: () = msg_send![view, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];
        Some(view)
    }
}

/// Pins a view's leading/trailing/top/bottom edges inside its parent with optional constants.
pub(crate) unsafe fn pin_edges(
    child: *mut AnyObject,
    parent: *mut AnyObject,
    top: f64,
    leading: f64,
    bottom: f64,
    trailing: f64,
) {
    unsafe {
        let c_t: *mut AnyObject = msg_send![child, topAnchor];
        let p_t: *mut AnyObject = msg_send![parent, topAnchor];
        let c_b: *mut AnyObject = msg_send![child, bottomAnchor];
        let p_b: *mut AnyObject = msg_send![parent, bottomAnchor];
        let c_l: *mut AnyObject = msg_send![child, leadingAnchor];
        let p_l: *mut AnyObject = msg_send![parent, leadingAnchor];
        let c_r: *mut AnyObject = msg_send![child, trailingAnchor];
        let p_r: *mut AnyObject = msg_send![parent, trailingAnchor];

        let ct: *mut AnyObject = msg_send![c_t, constraintEqualToAnchor: p_t, constant: top];
        let cb: *mut AnyObject = msg_send![c_b, constraintEqualToAnchor: p_b, constant: -bottom];
        let cl: *mut AnyObject = msg_send![c_l, constraintEqualToAnchor: p_l, constant: leading];
        let cr: *mut AnyObject = msg_send![c_r, constraintEqualToAnchor: p_r, constant: -trailing];

        let _: () = msg_send![ct, setActive: Bool::YES];
        let _: () = msg_send![cb, setActive: Bool::YES];
        let _: () = msg_send![cl, setActive: Bool::YES];
        let _: () = msg_send![cr, setActive: Bool::YES];
    }
}

pub(crate) unsafe fn topmost_view_controller(root: *mut AnyObject) -> *mut AnyObject {
    let mut current = root;
    unsafe {
        while !current.is_null() {
            let presented: *mut AnyObject = msg_send![current, presentedViewController];
            if presented.is_null() {
                break;
            }
            current = presented;
        }
    }
    current
}

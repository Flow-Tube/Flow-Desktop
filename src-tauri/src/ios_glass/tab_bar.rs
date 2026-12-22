//! Native iOS Liquid Glass `UITabBar` rendered above the `WKWebView`.

use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use block2::RcBlock;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::ios_chrome::{on_main_thread, root_view_controller};
use crate::ios_glass::{
    ANIMATION_OPTIONS, CGRect, CGSize, MAIN_THREAD_TIMEOUT, UIEdgeInsets, has_liquid_glass,
    ns_string, sf_symbol, uicolor_from_hex,
};

pub const TAB_SELECTED_EVENT: &str = "ios-glass-tab-selected";

const HIDE_OFFSET_PT: f64 = 128.0;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TabItemSpec {
    pub id: String,
    pub label: String,
    pub icon: String,
    pub selected_icon: String,
    /// Whether the label stands under the icon; `VoiceOver` reads it either way.
    pub show_label: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabBarMetrics {
    /// Resting space occupied from the top edge of the tab bar to the bottom of the screen, in pt.
    pub height: f64,
    /// Bottom safe-area inset (home indicator), in pt.
    pub safe_bottom: f64,
    /// Whether the running iOS version exposes native iOS 26+ `UIGlassEffect` Liquid Glass.
    pub liquid_glass: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TabSelectedPayload {
    id: String,
    reselected: bool,
}

#[derive(Default)]
struct TabState {
    items: Vec<TabItemSpec>,
    selected_id: Option<String>,
}

static APP: OnceLock<AppHandle> = OnceLock::new();
static TAB_BAR: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static TAB_DELEGATE: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static BOTTOM_CONSTRAINT: AtomicPtr<AnyObject> = AtomicPtr::new(std::ptr::null_mut());
static LAST_VISIBLE: AtomicBool = AtomicBool::new(false);
static LAST_HEIGHT_BITS: AtomicU64 = AtomicU64::new(0);
static VISIBILITY_GEN: AtomicU64 = AtomicU64::new(0);
static TAB_STATE: OnceLock<Mutex<TabState>> = OnceLock::new();

pub(crate) fn is_currently_visible() -> bool {
    LAST_VISIBLE.load(Ordering::Acquire)
}

pub(crate) fn current_visible_height() -> f64 {
    if !is_currently_visible() {
        return 0.0;
    }
    f64::from_bits(LAST_HEIGHT_BITS.load(Ordering::Acquire))
}

fn tab_state() -> &'static Mutex<TabState> {
    TAB_STATE.get_or_init(|| Mutex::new(TabState::default()))
}

extern "C-unwind" fn delegate_did_select_item(
    _this: &AnyObject,
    _sel: Sel,
    tab_bar: *mut AnyObject,
    item: *mut AnyObject,
) {
    if item.is_null() {
        return;
    }
    let tag: isize = unsafe { msg_send![item, tag] };
    if tag < 0 {
        return;
    }
    let index = tag as usize;

    let (tapped_id, reselected, restore_index) = {
        let Ok(mut state) = tab_state().lock() else {
            return;
        };
        let Some(spec) = state.items.get(index) else {
            return;
        };
        let tapped_id = spec.id.clone();
        let prev_selected = state.selected_id.clone();
        let reselected = prev_selected.as_deref() == Some(tapped_id.as_str());

        let restore_index = if tapped_id == "__more__" && !reselected {
            prev_selected
                .as_deref()
                .and_then(|prev| state.items.iter().position(|it| it.id == prev))
        } else {
            state.selected_id = Some(tapped_id.clone());
            None
        };
        (tapped_id, reselected, restore_index)
    };

    if let Some(prev_idx) = restore_index {
        if !tab_bar.is_null() {
            unsafe {
                let items: *mut AnyObject = msg_send![tab_bar, items];
                if !items.is_null() {
                    let count: usize = msg_send![items, count];
                    if prev_idx < count {
                        let prev_item: *mut AnyObject = msg_send![items, objectAtIndex: prev_idx];
                        let _: () = msg_send![tab_bar, setSelectedItem: prev_item];
                    }
                }
            }
        }
    }

    if let Some(app) = APP.get() {
        let _ = app.emit(
            TAB_SELECTED_EVENT,
            TabSelectedPayload {
                id: tapped_id,
                reselected,
            },
        );
    }
}

fn tab_delegate_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowGlassTabBarDelegate", class!(NSObject))
            .expect("FlowGlassTabBarDelegate class registration");
        builder.add_method(
            sel!(tabBar:didSelectItem:),
            delegate_did_select_item as extern "C-unwind" fn(_, _, _, _),
        );
        builder.register()
    })
}

unsafe fn ensure_tab_bar() -> Option<(*mut AnyObject, *mut AnyObject)> {
    let existing = TAB_BAR.load(Ordering::Acquire);
    let root = root_view_controller();
    if root.is_null() {
        return None;
    }
    let root_view: *mut AnyObject = unsafe { msg_send![root, view] };
    if root_view.is_null() {
        return None;
    }
    if !existing.is_null() {
        return Some((existing, root_view));
    }

    unsafe {
        let alloc_bar: Allocated<AnyObject> = msg_send![class!(UITabBar), alloc];
        let bar: Option<Retained<AnyObject>> = msg_send![alloc_bar, init];
        let bar = Retained::into_raw(bar?);

        let alloc_del: Allocated<AnyObject> = msg_send![tab_delegate_class(), alloc];
        let delegate: Option<Retained<AnyObject>> = msg_send![alloc_del, init];
        let delegate = Retained::into_raw(delegate?);

        let _: () = msg_send![bar, setDelegate: delegate];
        let _: () = msg_send![bar, setTranslatesAutoresizingMaskIntoConstraints: Bool::NO];

        if !has_liquid_glass() {
            if let Some(appearance_cls) = AnyClass::get(c"UITabBarAppearance") {
                let alloc_app: Allocated<AnyObject> = msg_send![appearance_cls, alloc];
                let appearance: Option<Retained<AnyObject>> = msg_send![alloc_app, init];
                if let Some(appearance) = appearance {
                    let _: () = msg_send![&*appearance, configureWithDefaultBackground];
                    let _: () = msg_send![bar, setStandardAppearance: &*appearance];
                    let responds: Bool =
                        msg_send![bar, respondsToSelector: sel!(setScrollEdgeAppearance:)];
                    if responds.as_bool() {
                        let _: () = msg_send![bar, setScrollEdgeAppearance: &*appearance];
                    }
                }
            }
        }

        let _: () = msg_send![bar, setAlpha: 0.0_f64];
        let _: () = msg_send![bar, setHidden: Bool::YES];
        let _: () = msg_send![bar, setUserInteractionEnabled: Bool::NO];

        let _: () = msg_send![root_view, addSubview: bar];

        let leading: *mut AnyObject = msg_send![bar, leadingAnchor];
        let trailing: *mut AnyObject = msg_send![bar, trailingAnchor];
        let bottom: *mut AnyObject = msg_send![bar, bottomAnchor];

        let root_leading: *mut AnyObject = msg_send![root_view, leadingAnchor];
        let root_trailing: *mut AnyObject = msg_send![root_view, trailingAnchor];
        // On iOS 26+ Liquid Glass, `UITabBar` already positions its floating capsule above the
        // home indicator using the window's bottom safe area. Pinning to `safeAreaLayoutGuide`
        // would double-apply the 34pt bottom inset and float the pill too high.
        let bottom_target: *mut AnyObject = if has_liquid_glass() {
            msg_send![root_view, bottomAnchor]
        } else {
            let safe_guide: *mut AnyObject = msg_send![root_view, safeAreaLayoutGuide];
            msg_send![safe_guide, bottomAnchor]
        };

        let c_lead: *mut AnyObject = msg_send![leading, constraintEqualToAnchor: root_leading];
        let c_trail: *mut AnyObject = msg_send![trailing, constraintEqualToAnchor: root_trailing];
        let c_bottom: Option<Retained<AnyObject>> =
            msg_send![bottom, constraintEqualToAnchor: bottom_target, constant: HIDE_OFFSET_PT];

        let _: () = msg_send![c_lead, setActive: Bool::YES];
        let _: () = msg_send![c_trail, setActive: Bool::YES];
        if let Some(c_bottom) = c_bottom {
            let _: () = msg_send![&*c_bottom, setActive: Bool::YES];
            BOTTOM_CONSTRAINT.store(Retained::into_raw(c_bottom), Ordering::Release);
        }

        TAB_DELEGATE.store(delegate, Ordering::Release);
        TAB_BAR.store(bar, Ordering::Release);
        let _: () = msg_send![root_view, layoutIfNeeded];
        Some((bar, root_view))
    }
}

unsafe fn apply_appearance(bar: *mut AnyObject, dark: bool, accent_hex: Option<&str>) {
    unsafe {
        let style: isize = if dark { 2 } else { 1 };
        let _: () = msg_send![bar, setOverrideUserInterfaceStyle: style];

        if let Some(hex) = accent_hex {
            let color = uicolor_from_hex(hex);
            if !color.is_null() {
                let _: () = msg_send![bar, setTintColor: color];
            }
        }
    }
}

unsafe fn apply_selection(bar: *mut AnyObject, selected_id: Option<&str>) {
    let target_index = {
        let Ok(mut state) = tab_state().lock() else {
            return;
        };
        state.selected_id = selected_id.map(str::to_owned);
        selected_id.and_then(|id| state.items.iter().position(|it| it.id == id))
    };

    unsafe {
        let items: *mut AnyObject = msg_send![bar, items];
        if items.is_null() {
            return;
        }
        let count: usize = msg_send![items, count];
        match target_index {
            Some(idx) if idx < count => {
                let item: *mut AnyObject = msg_send![items, objectAtIndex: idx];
                let _: () = msg_send![bar, setSelectedItem: item];
            }
            _ => {
                let nil: *mut AnyObject = std::ptr::null_mut();
                let _: () = msg_send![bar, setSelectedItem: nil];
            }
        }
    }
}

unsafe fn apply_visibility(
    bar: *mut AnyObject,
    root_view: *mut AnyObject,
    visible: bool,
    animated: bool,
) {
    let was_visible = LAST_VISIBLE.swap(visible, Ordering::AcqRel);
    let generation = VISIBILITY_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    let bottom_c = BOTTOM_CONSTRAINT.load(Ordering::Acquire);
    let target_constant = if visible { 0.0_f64 } else { HIDE_OFFSET_PT };
    let target_alpha = if visible { 1.0_f64 } else { 0.0_f64 };

    unsafe {
        if visible {
            let _: () = msg_send![bar, setHidden: Bool::NO];
            let _: () = msg_send![bar, setUserInteractionEnabled: Bool::YES];
        } else {
            let _: () = msg_send![bar, setUserInteractionEnabled: Bool::NO];
        }

        if !animated || was_visible == visible {
            if !bottom_c.is_null() {
                let _: () = msg_send![bottom_c, setConstant: target_constant];
            }
            let _: () = msg_send![bar, setAlpha: target_alpha];
            let _: () = msg_send![bar, setHidden: Bool::new(!visible)];
            crate::ios_glass::mini_player::sync_with_tab_bar(root_view, false);
            let _: () = msg_send![root_view, layoutIfNeeded];
            return;
        }

        if !bottom_c.is_null() {
            let _: () = msg_send![bottom_c, setConstant: target_constant];
        }
        crate::ios_glass::mini_player::sync_with_tab_bar(root_view, true);

        let bar_addr = bar as usize;
        let root_addr = root_view as usize;
        let animations = RcBlock::new(move || {
            let bar = bar_addr as *mut AnyObject;
            let root = root_addr as *mut AnyObject;
            let _: () = msg_send![bar, setAlpha: target_alpha];
            let _: () = msg_send![root, layoutIfNeeded];
        });
        let completion = RcBlock::new(move |_finished: Bool| {
            if !visible && VISIBILITY_GEN.load(Ordering::Acquire) == generation {
                let bar = bar_addr as *mut AnyObject;
                let _: () = msg_send![bar, setHidden: Bool::YES];
            }
        });

        let _: () = msg_send![
            class!(UIView),
            animateWithDuration: 0.32_f64,
            delay: 0.0_f64,
            usingSpringWithDamping: 0.88_f64,
            initialSpringVelocity: 0.0_f64,
            options: ANIMATION_OPTIONS,
            animations: &*animations,
            completion: &*completion
        ];
    }
}

unsafe fn measure_metrics(bar: *mut AnyObject, root_view: *mut AnyObject) -> TabBarMetrics {
    unsafe {
        let insets: UIEdgeInsets = msg_send![root_view, safeAreaInsets];
        let bounds: CGRect = msg_send![bar, bounds];
        let mut bar_h = bounds.size.height;
        if bar_h <= 0.0 {
            let intrinsic: CGSize = msg_send![bar, intrinsicContentSize];
            bar_h = if intrinsic.height > 0.0 {
                intrinsic.height
            } else if has_liquid_glass() {
                62.0
            } else {
                49.0
            };
        }
        let safe_bottom = insets.bottom.max(0.0);
        // When Liquid Glass is active, the tab bar is pinned directly to `root_view.bottomAnchor`
        // so `bar.bounds.size.height` already spans from the top of the floating bar to the bottom
        // edge of the screen (including the home-indicator margin).
        let total_height = if has_liquid_glass() {
            bar_h.max(safe_bottom + 54.0).round()
        } else {
            (bar_h + safe_bottom).round()
        };
        LAST_HEIGHT_BITS.store(total_height.to_bits(), Ordering::Release);
        TabBarMetrics {
            height: total_height,
            safe_bottom: safe_bottom.round(),
            liquid_glass: has_liquid_glass(),
        }
    }
}

#[tauri::command]
pub async fn ios_glass_configure_tab_bar(
    app: AppHandle,
    items: Vec<TabItemSpec>,
    selected_id: Option<String>,
    visible: bool,
    dark: bool,
    accent_hex: Option<String>,
) -> Result<TabBarMetrics, String> {
    let _ = APP.set(app.clone());
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        let Some((bar, root_view)) = ensure_tab_bar() else {
            return TabBarMetrics {
                height: 0.0,
                safe_bottom: 0.0,
                liquid_glass: has_liquid_glass(),
            };
        };

        let items_changed = tab_state()
            .lock()
            .map(|state| state.items != items)
            .unwrap_or(true);

        if items_changed {
            let ns_items: *mut AnyObject =
                msg_send![class!(NSMutableArray), arrayWithCapacity: items.len()];
            for (idx, spec) in items.iter().enumerate() {
                let label = ns_string(&spec.label);
                let title = if spec.show_label { label } else { ns_string("") };
                let image = sf_symbol(&spec.icon);
                let selected_image = sf_symbol(&spec.selected_icon);
                let alloc_item: Allocated<AnyObject> = msg_send![class!(UITabBarItem), alloc];
                let tab_item: Option<Retained<AnyObject>> = msg_send![
                    alloc_item,
                    initWithTitle: title,
                    image: image,
                    selectedImage: selected_image
                ];
                if let Some(tab_item) = tab_item {
                    let _: () = msg_send![&*tab_item, setTag: idx as isize];
                    let _: () = msg_send![&*tab_item, setAccessibilityLabel: label];
                    let _: () = msg_send![ns_items, addObject: &*tab_item];
                }
            }
            if let Ok(mut state) = tab_state().lock() {
                state.items = items;
            }
            let _: () = msg_send![bar, setItems: ns_items, animated: Bool::NO];
        }

        apply_appearance(bar, dark, accent_hex.as_deref());
        apply_selection(bar, selected_id.as_deref());
        apply_visibility(bar, root_view, visible, false);
        let _: () = msg_send![root_view, layoutIfNeeded];
        measure_metrics(bar, root_view)
    })
}

#[tauri::command]
pub async fn ios_glass_set_selected_tab(
    app: AppHandle,
    selected_id: Option<String>,
) -> Result<(), String> {
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        let bar = TAB_BAR.load(Ordering::Acquire);
        if bar.is_null() {
            return;
        }
        apply_selection(bar, selected_id.as_deref());
    })
}

#[tauri::command]
pub async fn ios_glass_set_tab_bar_visible(
    app: AppHandle,
    visible: bool,
    animated: bool,
) -> Result<(), String> {
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        let bar = TAB_BAR.load(Ordering::Acquire);
        if bar.is_null() {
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
        apply_visibility(bar, root_view, visible, animated);
    })
}

#[tauri::command]
pub async fn ios_glass_set_tab_bar_appearance(
    app: AppHandle,
    dark: bool,
    accent_hex: Option<String>,
) -> Result<(), String> {
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        let bar = TAB_BAR.load(Ordering::Acquire);
        if bar.is_null() {
            return;
        }
        apply_appearance(bar, dark, accent_hex.as_deref());
    })
}

#[tauri::command]
pub async fn ios_glass_tab_bar_metrics(app: AppHandle) -> Result<TabBarMetrics, String> {
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        let bar = TAB_BAR.load(Ordering::Acquire);
        let root = root_view_controller();
        if bar.is_null() || root.is_null() {
            return TabBarMetrics {
                height: 0.0,
                safe_bottom: 0.0,
                liquid_glass: has_liquid_glass(),
            };
        }
        let root_view: *mut AnyObject = msg_send![root, view];
        if root_view.is_null() {
            return TabBarMetrics {
                height: 0.0,
                safe_bottom: 0.0,
                liquid_glass: has_liquid_glass(),
            };
        }
        measure_metrics(bar, root_view)
    })
}

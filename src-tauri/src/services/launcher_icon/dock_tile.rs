//! macOS: the Dock tile plug-in in the app (`macos/dock-tile`) draws the picked icon while Flow is
//! closed. It reads the picture's name from Flow's own preferences, and redraws when told to.

use std::ffi::CString;

use objc2::rc::autoreleasepool;
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};

/// The preference the plug-in reads.
const KEY: &str = "FlowAppIcon";

pub fn update(identifier: &str, name: Option<&str>) {
    autoreleasepool(|_| {
        // SAFETY: NSUserDefaults and NSDistributedNotificationCenter may be used from any thread,
        // and every object passed is a live NSString or nil.
        unsafe {
            let defaults: *mut AnyObject = msg_send![class!(NSUserDefaults), standardUserDefaults];
            match name {
                Some(name) => {
                    let _: () =
                        msg_send![defaults, setObject: ns_string(name), forKey: ns_string(KEY)];
                }
                None => {
                    let _: () = msg_send![defaults, removeObjectForKey: ns_string(KEY)];
                }
            }
            let center: *mut AnyObject =
                msg_send![class!(NSDistributedNotificationCenter), defaultCenter];
            let nothing: *mut AnyObject = std::ptr::null_mut();
            let _: () = msg_send![
                center,
                postNotificationName: ns_string(&format!("{identifier}.app-icon-changed")),
                object: nothing,
                userInfo: nothing,
                deliverImmediately: true
            ];
        }
    });
}

fn ns_string(text: &str) -> *mut AnyObject {
    let text = CString::new(text.replace('\0', "")).unwrap_or_default();
    // SAFETY: a NUL-terminated UTF-8 string that outlives the call; the result is autoreleased.
    unsafe { msg_send![class!(NSString), stringWithUTF8String: text.as_ptr()] }
}

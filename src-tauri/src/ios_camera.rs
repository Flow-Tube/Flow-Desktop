//! Native QR code scanner for iOS using `AVCaptureSession` + `AVCaptureMetadataOutput`.
//!
//! Why: in iOS `WKWebView` on Tauri's `tauri://localhost` origin, `navigator.mediaDevices` is not
//! reliably exposed as a secure context, so `@zxing/browser`'s `getUserMedia` fails. Presenting a
//! native `UIViewController` with `AVCaptureSession` gives instant hardware-accelerated QR decoding
//! with the back camera and proper iOS permission handling.
//!
//! Only compiled for iOS, and only from `src-tauri/src/` (see `ios-immersive.py`).

use std::ffi::{CStr, CString, c_char, c_void};
use std::sync::{Mutex, OnceLock};

use objc2::encode::{Encode, Encoding, RefEncode};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};
use tauri::AppHandle;
use tokio::sync::oneshot;

use crate::ios_chrome::root_view_controller;

#[link(name = "AVFoundation", kind = "framework")]
#[link(name = "UIKit", kind = "framework")]
#[link(name = "QuartzCore", kind = "framework")]
unsafe extern "C" {}

unsafe extern "C" {
    fn dispatch_queue_create(label: *const c_char, attr: *const c_void) -> *mut AnyObject;
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}
// SAFETY: matches CoreGraphics' `CGPoint` on 64-bit iOS.
unsafe impl Encode for CGPoint {
    const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize {
    width: f64,
    height: f64,
}
// SAFETY: matches CoreGraphics' `CGSize` on 64-bit iOS.
unsafe impl Encode for CGSize {
    const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}
// SAFETY: matches CoreGraphics' `CGRect` on 64-bit iOS.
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
// SAFETY: matches UIKit's `UIEdgeInsets` on 64-bit iOS.
unsafe impl Encode for UIEdgeInsets {
    const ENCODING: Encoding = Encoding::Struct(
        "UIEdgeInsets",
        &[f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING],
    );
}

#[repr(C)]
struct CGColor {
    _priv: [u8; 0],
}
// SAFETY: opaque CoreGraphics `CGColor` pointer (`CGColorRef` = `^{CGColor=}`).
unsafe impl RefEncode for CGColor {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGColor", &[]));
}

struct ActiveScan {
    app: AppHandle,
    sender: Option<oneshot::Sender<Result<Option<String>, String>>>,
    session: *mut AnyObject,
    controller: *mut AnyObject,
    delegate: *mut AnyObject,
    queue: *mut AnyObject,
    preview_layer: *mut AnyObject,
    viewfinder_layer: *mut AnyObject,
    close_button: *mut AnyObject,
}

// SAFETY: ObjC pointers in `ActiveScan` are only dereferenced on the main thread (UIKit) or by
// AVFoundation's thread-safe `startRunning`/`stopRunning`, and each holds a `+1` retained reference
// balanced on teardown.
unsafe impl Send for ActiveScan {}

static ACTIVE_SCAN: OnceLock<Mutex<Option<ActiveScan>>> = OnceLock::new();

fn active_scan_lock() -> &'static Mutex<Option<ActiveScan>> {
    ACTIVE_SCAN.get_or_init(|| Mutex::new(None))
}

unsafe fn ns_string(text: &str) -> *mut AnyObject {
    let Ok(c_str) = CString::new(text) else {
        return std::ptr::null_mut();
    };
    unsafe { msg_send![class!(NSString), stringWithUTF8String: c_str.as_ptr()] }
}

unsafe fn rust_string(string: *mut AnyObject) -> String {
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

/// Maps `UIInterfaceOrientation` (1..=4) to `AVCaptureVideoOrientation` (identical raw values 1..=4).
fn current_video_orientation() -> isize {
    unsafe {
        let application: *mut AnyObject = msg_send![class!(UIApplication), sharedApplication];
        let mut window: *mut AnyObject = msg_send![application, keyWindow];
        if window.is_null() {
            let windows: *mut AnyObject = msg_send![application, windows];
            window = msg_send![windows, firstObject];
        }
        if !window.is_null() {
            let scene: *mut AnyObject = msg_send![window, windowScene];
            if !scene.is_null() {
                let orientation: isize = msg_send![scene, interfaceOrientation];
                if (1..=4).contains(&orientation) {
                    return orientation;
                }
            }
        }
        1 // Portrait
    }
}

fn layout_scanner_views(vc: *mut AnyObject) {
    let (preview_layer, viewfinder_layer, close_button) = {
        let Ok(guard) = active_scan_lock().lock() else {
            return;
        };
        let Some(scan) = guard.as_ref() else {
            return;
        };
        if scan.controller != vc {
            return;
        }
        (scan.preview_layer, scan.viewfinder_layer, scan.close_button)
    };

    unsafe {
        let view: *mut AnyObject = msg_send![vc, view];
        if view.is_null() {
            return;
        }
        let bounds: CGRect = msg_send![view, bounds];
        let insets: UIEdgeInsets = msg_send![view, safeAreaInsets];

        if !preview_layer.is_null() {
            let _: () = msg_send![preview_layer, setFrame: bounds];
            let connection: *mut AnyObject = msg_send![preview_layer, connection];
            if !connection.is_null() {
                let supported: Bool = msg_send![connection, isVideoOrientationSupported];
                if supported.as_bool() {
                    let _: () = msg_send![connection, setVideoOrientation: current_video_orientation()];
                }
            }
        }

        if !viewfinder_layer.is_null() {
            let min_side = bounds.size.width.min(bounds.size.height);
            let box_size = (min_side * 0.66).clamp(180.0, 320.0);
            let box_rect = CGRect {
                origin: CGPoint {
                    x: (bounds.size.width - box_size) / 2.0,
                    y: (bounds.size.height - box_size) / 2.0,
                },
                size: CGSize {
                    width: box_size,
                    height: box_size,
                },
            };
            let _: () = msg_send![viewfinder_layer, setFrame: box_rect];
        }

        if !close_button.is_null() {
            let btn_size = 44.0;
            let btn_rect = CGRect {
                origin: CGPoint {
                    x: (bounds.size.width - insets.right - btn_size - 16.0).max(16.0),
                    y: insets.top + 16.0,
                },
                size: CGSize {
                    width: btn_size,
                    height: btn_size,
                },
            };
            let _: () = msg_send![close_button, setFrame: btn_rect];
        }
    }
}

fn finish_scan(result: Result<Option<String>, String>) {
    let taken = active_scan_lock().lock().ok().and_then(|mut slot| slot.take());
    let Some(mut scan) = taken else {
        return;
    };
    if let Some(sender) = scan.sender.take() {
        let _ = sender.send(result);
    }

    let app = scan.app.clone();
    let session_ptr = scan.session as usize;
    let controller_ptr = scan.controller as usize;
    let delegate_ptr = scan.delegate as usize;
    let queue_ptr = scan.queue as usize;

    // Stop the capture session off the main thread, then dismiss and release ObjC objects on main.
    std::thread::spawn(move || {
        if session_ptr != 0 {
            unsafe {
                let session = session_ptr as *mut AnyObject;
                let running: Bool = msg_send![session, isRunning];
                if running.as_bool() {
                    let _: () = msg_send![session, stopRunning];
                }
            }
        }
        let _ = app.run_on_main_thread(move || unsafe {
            if controller_ptr != 0 {
                let vc = controller_ptr as *mut AnyObject;
                let nil: *mut AnyObject = std::ptr::null_mut();
                let _: () = msg_send![vc, dismissViewControllerAnimated: Bool::YES, completion: nil];
                drop(Retained::from_raw(vc));
            }
            if session_ptr != 0 {
                drop(Retained::from_raw(session_ptr as *mut AnyObject));
            }
            if delegate_ptr != 0 {
                drop(Retained::from_raw(delegate_ptr as *mut AnyObject));
            }
            if queue_ptr != 0 {
                drop(Retained::from_raw(queue_ptr as *mut AnyObject));
            }
        });
    });
}

extern "C-unwind" fn vc_view_did_layout_subviews(this: &AnyObject, _sel: Sel) {
    layout_scanner_views(std::ptr::from_ref(this).cast_mut());
}

extern "C-unwind" fn vc_close_tapped(_this: &AnyObject, _sel: Sel, _sender: *mut AnyObject) {
    finish_scan(Ok(None));
}

extern "C-unwind" fn vc_view_did_disappear(_this: &AnyObject, _sel: Sel, _animated: Bool) {
    finish_scan(Ok(None));
}

extern "C-unwind" fn delegate_did_output_metadata(
    _this: &AnyObject,
    _sel: Sel,
    _output: *mut AnyObject,
    metadata_objects: *mut AnyObject,
    _connection: *mut AnyObject,
) {
    if metadata_objects.is_null() {
        return;
    }
    unsafe {
        let count: usize = msg_send![metadata_objects, count];
        for i in 0..count {
            let obj: *mut AnyObject = msg_send![metadata_objects, objectAtIndex: i];
            if obj.is_null() {
                continue;
            }
            let responds: Bool = msg_send![obj, respondsToSelector: sel!(stringValue)];
            if !responds.as_bool() {
                continue;
            }
            let value: *mut AnyObject = msg_send![obj, stringValue];
            let text = rust_string(value);
            if !text.is_empty() {
                finish_scan(Ok(Some(text)));
                return;
            }
        }
    }
}

fn scanner_vc_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowQRScannerViewController", class!(UIViewController))
            .expect("FlowQRScannerViewController class registration");
        builder.add_method(
            sel!(viewDidLayoutSubviews),
            vc_view_did_layout_subviews as extern "C-unwind" fn(_, _),
        );
        builder.add_method(
            sel!(flowCloseScanner:),
            vc_close_tapped as extern "C-unwind" fn(_, _, _),
        );
        builder.add_method(
            sel!(viewDidDisappear:),
            vc_view_did_disappear as extern "C-unwind" fn(_, _, _),
        );
        builder.register()
    })
}

fn scanner_delegate_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| unsafe {
        let mut builder = ClassBuilder::new(c"FlowQRScannerDelegate", class!(NSObject))
            .expect("FlowQRScannerDelegate class registration");
        builder.add_method(
            sel!(captureOutput:didOutputMetadataObjects:fromConnection:),
            delegate_did_output_metadata as extern "C-unwind" fn(_, _, _, _, _),
        );
        builder.register()
    })
}

fn present_scanner_on_main(app: AppHandle, sender: oneshot::Sender<Result<Option<String>, String>>) {
    // Cancel any stale scan session before starting a new one.
    finish_scan(Ok(None));

    unsafe {
        let media_type = ns_string("vide");
        let auth_status: isize = msg_send![class!(AVCaptureDevice), authorizationStatusForMediaType: media_type];
        // 1 = Restricted, 2 = Denied. 0 (NotDetermined) prompts automatically when capture opens.
        if auth_status == 1 || auth_status == 2 {
            let _ = sender.send(Err(
                "Camera permission denied. Enable camera access for Flow in iOS Settings.".to_string(),
            ));
            return;
        }

        let root = root_view_controller();
        if root.is_null() {
            let _ = sender.send(Err("No window available to open the camera.".to_string()));
            return;
        }

        let device: *mut AnyObject = msg_send![class!(AVCaptureDevice), defaultDeviceWithMediaType: media_type];
        if device.is_null() {
            let _ = sender.send(Err("No camera available on this device.".to_string()));
            return;
        }

        let mut error: *mut AnyObject = std::ptr::null_mut();
        let input: *mut AnyObject = msg_send![
            class!(AVCaptureDeviceInput),
            deviceInputWithDevice: device,
            error: &mut error
        ];
        if input.is_null() {
            let message = if !error.is_null() {
                let desc: *mut AnyObject = msg_send![error, localizedDescription];
                rust_string(desc)
            } else {
                "Could not open the camera.".to_string()
            };
            let _ = sender.send(Err(message));
            return;
        }

        let alloc_session: Allocated<AnyObject> = msg_send![class!(AVCaptureSession), alloc];
        let created_session: Option<Retained<AnyObject>> = msg_send![alloc_session, init];
        let Some(session) = created_session else {
            let _ = sender.send(Err("Could not create camera capture session.".to_string()));
            return;
        };
        let can_input: Bool = msg_send![&*session, canAddInput: input];
        if !can_input.as_bool() {
            let _ = sender.send(Err("Camera input could not be attached.".to_string()));
            return;
        }
        let _: () = msg_send![&*session, addInput: input];

        let alloc_output: Allocated<AnyObject> = msg_send![class!(AVCaptureMetadataOutput), alloc];
        let created_output: Option<Retained<AnyObject>> = msg_send![alloc_output, init];
        let Some(output) = created_output else {
            let _ = sender.send(Err("Could not create QR metadata output.".to_string()));
            return;
        };
        let can_output: Bool = msg_send![&*session, canAddOutput: &*output];
        if !can_output.as_bool() {
            let _ = sender.send(Err("QR scanner output could not be attached.".to_string()));
            return;
        }
        let _: () = msg_send![&*session, addOutput: &*output];

        let alloc_delegate: Allocated<AnyObject> = msg_send![scanner_delegate_class(), alloc];
        let created_delegate: Option<Retained<AnyObject>> = msg_send![alloc_delegate, init];
        let Some(delegate) = created_delegate else {
            let _ = sender.send(Err("Could not initialize QR scanner delegate.".to_string()));
            return;
        };
        let queue_raw = dispatch_queue_create(c"dev.redshark.flow.qr".as_ptr(), std::ptr::null());
        if queue_raw.is_null() {
            let _ = sender.send(Err("Could not create QR scanner queue.".to_string()));
            return;
        }
        let _: () = msg_send![&*output, setMetadataObjectsDelegate: &*delegate, queue: queue_raw];

        let qr_type = ns_string("org.iso.QRCode");
        let available: *mut AnyObject = msg_send![&*output, availableMetadataObjectTypes];
        let supports_qr: Bool = msg_send![available, containsObject: qr_type];
        if !supports_qr.as_bool() {
            drop(Retained::from_raw(queue_raw));
            let _ = sender.send(Err("QR code scanning is not supported on this device.".to_string()));
            return;
        }
        let types: *mut AnyObject = msg_send![class!(NSArray), arrayWithObject: qr_type];
        let _: () = msg_send![&*output, setMetadataObjectTypes: types];

        let alloc_vc: Allocated<AnyObject> = msg_send![scanner_vc_class(), alloc];
        let created_vc: Option<Retained<AnyObject>> = msg_send![alloc_vc, init];
        let Some(vc) = created_vc else {
            drop(Retained::from_raw(queue_raw));
            let _ = sender.send(Err("Could not create scanner view.".to_string()));
            return;
        };
        // 0 = UIModalPresentationFullScreen
        let _: () = msg_send![&*vc, setModalPresentationStyle: 0isize];
        let view: *mut AnyObject = msg_send![&*vc, view];
        let black: *mut AnyObject = msg_send![class!(UIColor), blackColor];
        let _: () = msg_send![view, setBackgroundColor: black];

        let preview_layer: *mut AnyObject =
            msg_send![class!(AVCaptureVideoPreviewLayer), layerWithSession: &*session];
        let gravity = ns_string("AVLayerVideoGravityResizeAspectFill");
        let _: () = msg_send![preview_layer, setVideoGravity: gravity];
        let view_layer: *mut AnyObject = msg_send![view, layer];
        let _: () = msg_send![view_layer, addSublayer: preview_layer];

        // Viewfinder frame centered over the camera feed.
        let viewfinder_layer: *mut AnyObject = msg_send![class!(CALayer), layer];
        let white: *mut AnyObject = msg_send![class!(UIColor), colorWithWhite: 1.0_f64, alpha: 0.85_f64];
        let white_cg: *mut CGColor = msg_send![white, CGColor];
        let _: () = msg_send![viewfinder_layer, setBorderColor: white_cg];
        let _: () = msg_send![viewfinder_layer, setBorderWidth: 2.5_f64];
        let _: () = msg_send![viewfinder_layer, setCornerRadius: 16.0_f64];
        let _: () = msg_send![view_layer, addSublayer: viewfinder_layer];

        // Top-right close button.
        let close_button: *mut AnyObject = msg_send![class!(UIButton), buttonWithType: 0isize];
        let dark_bg: *mut AnyObject = msg_send![class!(UIColor), colorWithWhite: 0.0_f64, alpha: 0.6_f64];
        let _: () = msg_send![close_button, setBackgroundColor: dark_bg];
        let btn_layer: *mut AnyObject = msg_send![close_button, layer];
        let _: () = msg_send![btn_layer, setCornerRadius: 22.0_f64];
        let _: () = msg_send![close_button, setTitle: ns_string("✕"), forState: 0usize];
        let pure_white: *mut AnyObject = msg_send![class!(UIColor), whiteColor];
        let _: () = msg_send![close_button, setTitleColor: pure_white, forState: 0usize];
        let title_label: *mut AnyObject = msg_send![close_button, titleLabel];
        let font: *mut AnyObject = msg_send![class!(UIFont), boldSystemFontOfSize: 20.0_f64];
        let _: () = msg_send![title_label, setFont: font];
        // 1 << 6 = UIControlEventTouchUpInside
        let _: () = msg_send![
            close_button,
            addTarget: &*vc,
            action: sel!(flowCloseScanner:),
            forControlEvents: 64usize
        ];
        let _: () = msg_send![view, addSubview: close_button];

        let session_raw = Retained::into_raw(session);
        let vc_raw = Retained::into_raw(vc);
        let delegate_raw = Retained::into_raw(delegate);

        if let Ok(mut slot) = active_scan_lock().lock() {
            *slot = Some(ActiveScan {
                app: app.clone(),
                sender: Some(sender),
                session: session_raw,
                controller: vc_raw,
                delegate: delegate_raw,
                queue: queue_raw,
                preview_layer,
                viewfinder_layer,
                close_button,
            });
        }

        layout_scanner_views(vc_raw);
        let nil: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![root, presentViewController: vc_raw, animated: Bool::YES, completion: nil];

        // Start capture off the main thread so the modal animation stays smooth.
        let session_bg = Retained::retain(session_raw).map_or(0usize, |r| Retained::into_raw(r) as usize);
        std::thread::spawn(move || {
            if session_bg != 0 {
                let s = session_bg as *mut AnyObject;
                let _: () = msg_send![s, startRunning];
                drop(Retained::from_raw(s));
            }
        });
    }
}

/// Presents a native full-screen QR code scanner on iOS. Returns `Some(text)` when a QR code is
/// scanned, or `None` if the user closes the scanner.
#[tauri::command]
pub async fn ios_scan_qr_code(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = oneshot::channel();
    let app_for_main = app.clone();
    app.run_on_main_thread(move || present_scanner_on_main(app_for_main, tx))
        .map_err(|error| error.to_string())?;
    rx.await.unwrap_or(Ok(None))
}

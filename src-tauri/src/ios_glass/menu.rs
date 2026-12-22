//! Native iOS `UIAlertController` action sheets (automatically rendered in Liquid Glass on
//! iOS 26+, with full `UIPopoverPresentationController` anchoring so iPad never crashes).

use std::sync::{Arc, Mutex};

use block2::RcBlock;
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use serde::Deserialize;
use tauri::AppHandle;
use tokio::sync::oneshot;

use crate::ios_chrome::{on_main_thread, root_view_controller};
use crate::ios_glass::{
    CGPoint, CGRect, CGSize, MAIN_THREAD_TIMEOUT, ns_string, topmost_view_controller,
};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionSheetItem {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub destructive: bool,
}

/// Presents a native iOS action sheet (Liquid Glass on iOS 26+) and resolves with the chosen
/// item's `id`, or `None` if cancelled.
#[tauri::command]
pub async fn ios_glass_show_action_sheet(
    app: AppHandle,
    title: Option<String>,
    message: Option<String>,
    items: Vec<ActionSheetItem>,
    cancel_label: String,
    anchor_x: Option<f64>,
    anchor_y: Option<f64>,
) -> Result<Option<String>, String> {
    let (sender, receiver) = oneshot::channel::<Option<String>>();
    let shared_tx = Arc::new(Mutex::new(Some(sender)));

    app.run_on_main_thread(move || unsafe {
        let root = root_view_controller();
        let presenter = topmost_view_controller(root);
        if presenter.is_null() {
            if let Ok(mut slot) = shared_tx.lock() {
                if let Some(tx) = slot.take() {
                    let _ = tx.send(None);
                }
            }
            return;
        }

        let ns_title = title
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| ns_string(s))
            .unwrap_or(std::ptr::null_mut());
        let ns_message = message
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| ns_string(s))
            .unwrap_or(std::ptr::null_mut());

        // UIAlertControllerStyleActionSheet = 0
        let alert: *mut AnyObject = msg_send![
            class!(UIAlertController),
            alertControllerWithTitle: ns_title,
            message: ns_message,
            preferredStyle: 0_isize
        ];
        if alert.is_null() {
            if let Ok(mut slot) = shared_tx.lock() {
                if let Some(tx) = slot.take() {
                    let _ = tx.send(None);
                }
            }
            return;
        }

        for item in items {
            let tx_clone = Arc::clone(&shared_tx);
            let item_id = item.id;
            let handler = RcBlock::new(move |_action: *mut AnyObject| {
                if let Ok(mut slot) = tx_clone.lock() {
                    if let Some(tx) = slot.take() {
                        let _ = tx.send(Some(item_id.clone()));
                    }
                }
            });
            // UIAlertActionStyleDefault = 0, UIAlertActionStyleDestructive = 2
            let style: isize = if item.destructive { 2 } else { 0 };
            let ns_label = ns_string(&item.label);
            let action: *mut AnyObject = msg_send![
                class!(UIAlertAction),
                actionWithTitle: ns_label,
                style: style,
                handler: &*handler
            ];
            if !action.is_null() {
                let _: () = msg_send![alert, addAction: action];
            }
        }

        let tx_cancel = Arc::clone(&shared_tx);
        let cancel_handler = RcBlock::new(move |_action: *mut AnyObject| {
            if let Ok(mut slot) = tx_cancel.lock() {
                if let Some(tx) = slot.take() {
                    let _ = tx.send(None);
                }
            }
        });
        let ns_cancel = ns_string(if cancel_label.is_empty() {
            "Cancel"
        } else {
            &cancel_label
        });
        // UIAlertActionStyleCancel = 1
        let cancel_action: *mut AnyObject = msg_send![
            class!(UIAlertAction),
            actionWithTitle: ns_cancel,
            style: 1_isize,
            handler: &*cancel_handler
        ];
        if !cancel_action.is_null() {
            let _: () = msg_send![alert, addAction: cancel_action];
        }

        // iPad requires popoverPresentationController sourceView + sourceRect for ActionSheet.
        let popover: *mut AnyObject = msg_send![alert, popoverPresentationController];
        if !popover.is_null() {
            let view: *mut AnyObject = msg_send![presenter, view];
            if !view.is_null() {
                let bounds: CGRect = msg_send![view, bounds];
                let x = anchor_x.unwrap_or(bounds.size.width * 0.5);
                let y = anchor_y.unwrap_or(bounds.size.height - 96.0);
                let rect = CGRect {
                    origin: CGPoint { x, y },
                    size: CGSize {
                        width: 1.0,
                        height: 1.0,
                    },
                };
                let _: () = msg_send![popover, setSourceView: view];
                let _: () = msg_send![popover, setSourceRect: rect];
                // UIPopoverArrowDirectionAny = 15
                let _: () = msg_send![popover, setPermittedArrowDirections: 15_usize];
            }
        }

        let nil: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![
            presenter,
            presentViewController: alert,
            animated: Bool::YES,
            completion: nil
        ];
    })
    .map_err(|e| e.to_string())?;

    // Tapping outside an iPad popover deallocates the alert and drops all action blocks, which
    // closes the channel cleanly; treat that the same as tapping Cancel (`None`).
    Ok(receiver.await.ok().flatten())
}

/// Copies text to the system pasteboard, also when the tap came from native controls: the web view
/// only lets the page copy during a tap on the page itself.
#[tauri::command]
pub async fn ios_glass_copy_text(app: AppHandle, text: String) -> Result<(), String> {
    on_main_thread(&app, MAIN_THREAD_TIMEOUT, move || unsafe {
        let pasteboard: *mut AnyObject = msg_send![class!(UIPasteboard), generalPasteboard];
        let _: () = msg_send![pasteboard, setString: ns_string(&text)];
    })
}

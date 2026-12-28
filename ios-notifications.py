#!/usr/bin/env python3
"""New-upload notifications through Flow's own bridge (src-tauri/src/ios_notifications.rs).

tauri-plugin-notification can't tell which video a notification is about and crashes on a tap on one it did
not post since the app started; nothing asked for the permission either.

Run from the repository root, after ios-codecs.py. Every edit is an exact-text replacement and the script
stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-notifications: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


# 1. The module, its start and its command.
LIB = "src-tauri/src/lib.rs"
replace(
    LIB,
    '#[cfg(target_os = "ios")]\nmod ios_device;\n',
    '#[cfg(target_os = "ios")]\nmod ios_device;\n#[cfg(target_os = "ios")]\nmod ios_notifications;\n'
    '#[cfg(any(target_os = "ios", test))]\nmod ios_refresh;\n'
    '#[cfg(any(target_os = "ios", test))]\nmod ios_updates;\n',
)
replace(
    LIB,
    "            ios_device::start(app.handle());\n",
    '            ios_device::start(app.handle());\n            #[cfg(target_os = "ios")]\n'
    "            ios_notifications::start(app.handle());\n",
)
# Its handler reads the settings, so it waits for the database.
replace(
    LIB,
    "            services::notification_service::spawn_poll_loop(app.handle().clone(), pool.clone());\n",
    "            services::notification_service::spawn_poll_loop(app.handle().clone(), pool.clone());\n"
    '            #[cfg(target_os = "ios")]\n'
    "            ios_refresh::start(app.handle());\n",
)
replace(
    LIB,
    "            ios_device::ios_open_notification_settings,\n",
    "            ios_device::ios_open_notification_settings,\n"
    "            ios_notifications::ios_take_notification_tap,\n"
    "            ios_notifications::ios_take_update_notification_tap,\n"
    "            ios_updates::ios_check_app_update,\n"
    "            ios_updates::ios_notify_app_update,\n",
)
replace(
    "src-tauri/build.rs",
    '            .file("ios/FlowDevice.m")\n',
    '            .file("ios/FlowDevice.m")\n            .file("ios/FlowNotifications.m")\n            .file("ios/FlowRefresh.m")\n',
)
replace("src-tauri/build.rs", 'for framework in ["LocalAuthentication", ', 'for framework in ["BackgroundTasks", "LocalAuthentication", ')

# 2. The subscription check asks for the permission and posts through the bridge.
SERVICE = "src-tauri/src/services/notification_service.rs"
replace(
    SERVICE,
    "#[cfg(not(windows))]\nuse tauri_plugin_notification::NotificationExt;\n",
    '#[cfg(not(any(windows, target_os = "ios")))]\nuse tauri_plugin_notification::NotificationExt;\n',
)
replace(
    SERVICE,
    "#[cfg(not(windows))]\nasync fn post_native_toast(\n",
    '#[cfg(target_os = "ios")]\n'
    "async fn post_native_toast(\n"
    "    _app: &AppHandle,\n"
    "    client: &reqwest::Client,\n"
    "    pending: &[PendingNotification],\n"
    ") {\n"
    "    let shown = &pending[..pending.len().min(MAX_NATIVE_TOASTS)];\n"
    "    crate::ios_notifications::post(client, shown).await;\n"
    "}\n\n"
    '#[cfg(not(any(windows, target_os = "ios")))]\nasync fn post_native_toast(\n',
)
replace(
    SERVICE,
    "    if targets.is_empty() {\n        return Ok(0);\n    }\n",
    "    if targets.is_empty() {\n        return Ok(0);\n    }\n"
    '    #[cfg(target_os = "ios")]\n'
    "    crate::ios_notifications::ask_permission();\n",
)

# 2b. The check in the background: one at a time, told channel by channel, as iOS can stop it any moment.
replace(SERVICE, "async fn interval_minutes(", "pub(crate) async fn interval_minutes(")
replace(
    SERVICE,
    "pub async fn poll_subscriptions(app: &AppHandle, pool: &sqlx::SqlitePool) -> AppResult<usize> {\n",
    "static POLLING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());\n\n"
    "pub async fn poll_subscriptions(app: &AppHandle, pool: &sqlx::SqlitePool) -> AppResult<usize> {\n"
    "    let _one_at_a_time = POLLING.lock().await;\n"
    '    #[cfg(target_os = "ios")]\n'
    "    crate::ios_refresh::note_check();\n",
)
replace(
    SERVICE,
    "    let mut pending: Vec<PendingNotification> = Vec::new();\n    let mut seen = HashSet::new();\n",
    "    let mut pending: Vec<PendingNotification> = Vec::new();\n    let mut delivered = 0;\n    let mut seen = HashSet::new();\n",
)
replace(
    SERVICE,
    '                Err(error) => tracing::warn!(%error, "Subscription channel check failed"),\n            }\n        }\n    }\n\n'
    "    deliver(app, pool, &pending).await\n}\n",
    '                Err(error) => tracing::warn!(%error, "Subscription channel check failed"),\n            }\n        }\n'
    "        delivered += deliver(app, pool, &pending).await?;\n        pending.clear();\n    }\n\n"
    "    Ok(delivered)\n}\n",
)

# 3. The page takes the tapped video, also the one that started the app.
API = "src/lib/api/notifications.ts"
replace(
    API,
    'import { invokeBackend } from "./errors";\n',
    'import { invokeBackend } from "./errors";\nimport { onNotificationTapped } from "../iosNotifications";\n',
)
replace(
    API,
    "  return listen<string>(ACTIVATE_NOTIFICATION_EVENT, (event) => {\n"
    "    if (event.payload) callback(event.payload);\n"
    "  });\n",
    "  return onNotificationTapped((onTap) => listen(ACTIVATE_NOTIFICATION_EVENT, onTap), callback);\n",
)

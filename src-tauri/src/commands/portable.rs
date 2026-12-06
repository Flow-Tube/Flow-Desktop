//! The portable Windows copy, for Settings > About: where it keeps its data, and removing what it
//! left on this computer outside its folder.

use serde::Serialize;
use tauri::AppHandle;

use crate::errors::{AppError, ErrorResponse};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableInfo {
    folder: String,
}

/// The folder a portable copy runs from, or nothing for an installed app.
#[tauri::command]
#[must_use]
pub fn portable_info() -> Option<PortableInfo> {
    crate::portable::folder().map(|folder| PortableInfo {
        folder: folder.display().to_string(),
    })
}

#[tauri::command]
pub async fn portable_reveal_folder(app: AppHandle) -> Result<(), ErrorResponse> {
    let folder = crate::portable::folder().ok_or_else(not_portable)?;
    super::external::open_folder(&app, folder).await?;
    Ok(())
}

/// Removes this copy's keychain items and its notification entry, then closes Flow so nothing
/// writes them again. The folder itself stays as it is.
#[tauri::command]
#[cfg_attr(not(windows), allow(clippy::unused_async))]
pub async fn portable_remove_traces(app: AppHandle) -> Result<(), ErrorResponse> {
    let suffix = crate::portable::keychain_suffix().ok_or_else(not_portable)?;
    #[cfg(windows)]
    {
        let removed = crate::security::keychain::off_thread(move || {
            crate::security::keychain::remove_portable_items(suffix)
        })
        .await
        .map_err(|error| AppError::Internal(error.message.to_owned()))?;
        crate::services::win_notify::forget_registration();
        tracing::info!(
            removed,
            "removed this portable copy's traces from the computer"
        );
        app.exit(0);
    }
    #[cfg(not(windows))]
    let _ = (app, suffix);
    Ok(())
}

fn not_portable() -> ErrorResponse {
    AppError::Internal("This copy of Flow isn't portable".into()).into()
}

use std::sync::Arc;

use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, State};

use crate::errors::{AppError, AppResult, ErrorResponse};
use crate::music_brain::store::MusicBrainStore;
use crate::profiles::registry::{NAME_MAX_UNITS, Profile, ProfileAvatar};
use crate::services::profile_service::{NewProfile, ProfileService, ProfilesView};
use crate::services::profile_shortcut::{self, Shortcut};
use crate::services::recommendation_service::RecommendationService;
use crate::services::shell_pages::LaunchRequest;
use crate::sync::session::SyncManager;
use crate::sync2::profile_actions;

#[tauri::command]
pub fn profiles_list(service: State<'_, ProfileService>) -> Result<ProfilesView, ErrorResponse> {
    service.list().map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn profiles_create(
    request: NewProfile,
    pool: State<'_, SqlitePool>,
    service: State<'_, ProfileService>,
    recommendation: State<'_, RecommendationService>,
    music_brain: State<'_, Arc<MusicBrainStore>>,
) -> Result<Profile, ErrorResponse> {
    async {
        // A copied engine is read from the database; the resident brains hold the newest state.
        if request.copy.recommendations {
            recommendation.flush_brain().await?;
            music_brain.flush().await?;
        }
        service.create(&pool, request).await
    }
    .await
    .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn profiles_rename(
    app: AppHandle,
    id: String,
    name: String,
    service: State<'_, ProfileService>,
) -> Result<Profile, ErrorResponse> {
    let profile = service
        .rename(&id, &name)
        .await
        .map_err(ErrorResponse::from)?;
    if let Err(error) = profile_actions::renamed(&app, &id, &profile.name).await {
        tracing::warn!(target: "flow::sync2", kind = error.kind(), "synced profile name not updated");
    }
    Ok(profile)
}

#[tauri::command]
pub async fn profiles_set_look(
    id: String,
    color_key: String,
    avatar: ProfileAvatar,
    service: State<'_, ProfileService>,
) -> Result<Profile, ErrorResponse> {
    service
        .set_look(&id, &color_key, avatar)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn profiles_delete(
    app: AppHandle,
    id: String,
    pool: State<'_, SqlitePool>,
    service: State<'_, ProfileService>,
) -> Result<(), ErrorResponse> {
    service
        .delete(&pool, &id)
        .await
        .map_err(ErrorResponse::from)?;
    if let Err(error) = shortcut_task(&app, &id, Shortcut::remove).await {
        tracing::warn!(profile = %id, ?error, "could not remove a deleted profile's shortcut");
    }
    profile_actions::deleted(&app, &id)
        .await
        .map_err(|e| crate::commands::linked::err(&e))
}

/// Whether this launch should ask who's watching; true once per process at most.
#[tauri::command]
pub fn profiles_take_launch_question(
    service: State<'_, ProfileService>,
    request: State<'_, LaunchRequest>,
) -> Result<bool, ErrorResponse> {
    service
        .take_launch_question(request.profile())
        .map_err(ErrorResponse::from)
}

/// The profile this launch's shortcut opens, once, unless it no longer exists.
#[tauri::command]
#[must_use]
pub fn profiles_take_launch_profile(
    service: State<'_, ProfileService>,
    request: State<'_, LaunchRequest>,
) -> Option<String> {
    request
        .take_profile()
        .filter(|id| service.exists(id))
        .map(ToOwned::to_owned)
}

/// Makes a shortcut that opens this profile. `name` is the profile's name as the UI shows it, and
/// `icon` its avatar as a base64 PNG.
#[tauri::command]
pub async fn profiles_create_shortcut(
    id: String,
    name: String,
    icon: String,
    app: AppHandle,
    service: State<'_, ProfileService>,
) -> Result<(), ErrorResponse> {
    if !service.exists(&id) {
        return Err(AppError::ProfileNotFound(id).into());
    }
    let icon = profile_shortcut::decode_icon(&icon)
        .ok_or_else(|| ErrorResponse::from(AppError::ProfilePhotoInvalid("shortcutIcon".into())))?;
    let name: String = name.trim().chars().take(NAME_MAX_UNITS).collect();
    let product = app.config().product_name.as_deref().unwrap_or("Flow");
    let label = format!("{name} - {product}");
    shortcut_task(&app, &id, move |shortcut| shortcut.create(&label, &icon))
        .await
        .map_err(ErrorResponse::from)
}

async fn shortcut_task(
    app: &AppHandle,
    id: &str,
    task: impl FnOnce(&Shortcut) -> std::io::Result<()> + Send + 'static,
) -> AppResult<()> {
    let shortcut = Shortcut {
        profile_id: id.to_string(),
        identifier: app.config().identifier.clone(),
        data_dir: app
            .path()
            .app_data_dir()
            .map_err(|error| AppError::Internal(error.to_string()))?,
    };
    tokio::task::spawn_blocking(move || task(&shortcut))
        .await
        .map_err(|error| AppError::Internal(error.to_string()))?
        .map_err(|error| AppError::Internal(error.to_string()))
}

#[tauri::command]
pub async fn profiles_set_ask_whos_watching(
    ask: bool,
    service: State<'_, ProfileService>,
) -> Result<(), ErrorResponse> {
    service
        .set_ask_whos_watching(ask)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn profiles_prepare_switch(
    id: String,
    app: AppHandle,
    service: State<'_, ProfileService>,
    sync: State<'_, Arc<SyncManager>>,
) -> Result<(), ErrorResponse> {
    let sync_busy = sync.is_busy().await || crate::sync2::service::is_syncing(&app);
    service
        .prepare_switch(&id, sync_busy)
        .map_err(ErrorResponse::from)
}

/// Resets the running profile: leaves the sync group first so the other devices keep their
/// data, marks the reset, and relaunches. The wipe itself runs at the next start.
#[tauri::command]
pub async fn profiles_reset(
    delete_downloads: bool,
    app: AppHandle,
    service: State<'_, ProfileService>,
    sync: State<'_, Arc<SyncManager>>,
) -> Result<(), ErrorResponse> {
    let sync_busy = sync.is_busy().await || crate::sync2::service::is_syncing(&app);
    if !sync_busy && profile_actions::syncs_link(&app).await {
        crate::sync2::actions::leave_if_linked(&app)
            .await
            .map_err(|e| crate::commands::linked::err(&e))?;
    }
    let scope = service
        .request_reset(sync_busy, delete_downloads)
        .await
        .map_err(ErrorResponse::from)?;
    // A fresh install has no sync keys: the next link pairs this device as a new one.
    if scope == crate::profiles::reset::ResetScope::App
        && let Err(error) = crate::sync2::actions::forget_keys().await
    {
        tracing::warn!(%error, "could not forget the sync keys for the app reset");
    }
    crate::relaunch::request();
    app.exit(0);
    Ok(())
}

/// "done" or "failed" once, on the first start after a reset.
#[tauri::command]
pub fn profiles_take_reset_outcome(
    outcome: State<'_, crate::profiles::reset::ResetOutcome>,
) -> Option<&'static str> {
    outcome.take()
}

#[tauri::command]
pub fn profiles_cancel_switch(service: State<'_, ProfileService>) {
    service.cancel_switch();
}

/// The last step of a switch, once every window has saved its work: flush the engines,
/// make the profile active for the next process, and relaunch.
#[tauri::command]
pub async fn profiles_switch(
    id: String,
    app: AppHandle,
    service: State<'_, ProfileService>,
    recommendation: State<'_, RecommendationService>,
    music_brain: State<'_, Arc<MusicBrainStore>>,
) -> Result<(), ErrorResponse> {
    async {
        recommendation.settle_watch_session(None).await?;
        recommendation.flush_brain().await?;
        music_brain.flush().await?;
        service.finish_switch(&id).await
    }
    .await
    .map_err(ErrorResponse::from)?;
    crate::relaunch::request();
    app.exit(0);
    Ok(())
}

/// A link that arrived during a switch; opened by the next process instead.
#[tauri::command]
pub fn profiles_hold_link(url: String, service: State<'_, ProfileService>) -> bool {
    service.hold_link(&url)
}

#[tauri::command]
pub fn profiles_take_held_link(service: State<'_, ProfileService>) -> Option<String> {
    service.take_held_link()
}

/// Makes the picture at `path` (chosen in the system file dialog) the profile's avatar.
#[tauri::command]
pub async fn profiles_set_photo(
    id: String,
    path: String,
    service: State<'_, ProfileService>,
) -> Result<Profile, ErrorResponse> {
    service
        .set_photo(&id, path.into())
        .await
        .map_err(ErrorResponse::from)
}

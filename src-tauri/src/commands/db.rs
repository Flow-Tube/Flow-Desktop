use crate::api::innertube::core::{locale, remote_decoder};
use crate::api::innertube::extractors::audio_preference;
use crate::api::{app_proxy, ip_family};
use crate::commands::linked::err as linked_err;
use crate::db::settings;
use crate::db::watch_history::{self, WatchHistoryRecord};
use crate::errors::{AppError, ErrorResponse};
use crate::services::app_icon;
use crate::sync::error::SyncError;
use crate::sync::local_edits;
use crate::sync2::actions::{leave_if_linked, reset_local_data};
use crate::sync2::profile_actions::{edits_sync, syncs_link};
use crate::sync2::push::push_soon;
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub async fn get_watch_history(
    limit: i64,
    offset: i64,
    pool: State<'_, SqlitePool>,
) -> Result<Vec<WatchHistoryRecord>, ErrorResponse> {
    let (include_shorts, include_music) = tokio::join!(
        crate::db::settings::is_enabled(&pool, "shorts_content_enabled"),
        crate::db::settings::is_enabled(&pool, "music_content_enabled"),
    );
    watch_history::get_filtered_watch_history(&pool, limit, offset, include_shorts, include_music)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_music_history(
    limit: i64,
    offset: i64,
    pool: State<'_, SqlitePool>,
) -> Result<Vec<WatchHistoryRecord>, ErrorResponse> {
    watch_history::get_music_history(&pool, limit, offset)
        .await
        .map_err(ErrorResponse::from)
}

/// `watch_history` is a sync collection and feeds the recommenders: a file on this computer or a
/// movie means nothing to either.
fn refuse_non_youtube(records: &[WatchHistoryRecord]) -> Result<(), ErrorResponse> {
    if records
        .iter()
        .any(|record| crate::titles::id::is_non_youtube_id(&record.video_id))
    {
        return Err(ErrorResponse::from(AppError::Validation(
            "Only YouTube videos can enter watch history".into(),
        )));
    }
    Ok(())
}

/// `progress` marks the position a player saves every few seconds while it plays; that goes out
/// once playback settles ([`watch_history_settled`]), not on every save.
#[tauri::command]
pub async fn add_watch_record(
    app: AppHandle,
    record: WatchHistoryRecord,
    progress: Option<bool>,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    refuse_non_youtube(std::slice::from_ref(&record))?;
    watch_history::upsert_watch_record(&pool, &record)
        .await
        .map_err(ErrorResponse::from)?;
    if progress != Some(true) && edits_sync(&app).await {
        push_soon(&app);
    }
    Ok(())
}

/// A player paused, stopped or moved on, so the history it saved while playing can go out.
#[tauri::command]
pub async fn watch_history_settled(app: AppHandle) {
    if edits_sync(&app).await {
        push_soon(&app);
    }
}

/// Undo of a removal, which unlike a new watch must beat the deletion it takes back.
#[tauri::command]
pub async fn restore_watch_record(
    app: AppHandle,
    record: WatchHistoryRecord,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    refuse_non_youtube(std::slice::from_ref(&record))?;
    watch_history::upsert_watch_record(&pool, &record)
        .await
        .map_err(ErrorResponse::from)?;
    note_sync_failure(local_edits::stamp_restored_watch(&pool, &record.video_id).await);
    if edits_sync(&app).await {
        push_soon(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn add_watch_records_bulk(
    app: AppHandle,
    records: Vec<WatchHistoryRecord>,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    refuse_non_youtube(&records)?;
    watch_history::upsert_watch_records_bulk(&pool, &records)
        .await
        .map_err(ErrorResponse::from)?;
    if edits_sync(&app).await {
        push_soon(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_watch_record(
    app: AppHandle,
    video_id: String,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    if edits_sync(&app).await {
        note_sync_failure(local_edits::record_watch_deletion(&pool, Some(&video_id)).await);
        push_soon(&app);
    }
    watch_history::delete_watch_record(&pool, &video_id)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_watch_records(
    video_ids: Vec<String>,
    pool: State<'_, SqlitePool>,
) -> Result<Vec<WatchHistoryRecord>, ErrorResponse> {
    watch_history::get_watch_records(&pool, &video_ids)
        .await
        .map_err(ErrorResponse::from)
}

/// How far each video was watched, for the progress bar on every card.
#[tauri::command]
pub async fn get_watch_progress(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<(String, i64, i64)>, ErrorResponse> {
    watch_history::watch_progress(&pool)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn get_watch_history_years(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<i64>, ErrorResponse> {
    watch_history::watch_history_years(&pool)
        .await
        .map_err(ErrorResponse::from)
}

/// `(channel_id, videos watched)` for every channel in the watch history.
#[tauri::command]
pub async fn get_watched_count_by_channel(
    pool: State<'_, SqlitePool>,
) -> Result<Vec<(String, i64)>, ErrorResponse> {
    watch_history::watched_count_by_channel(&pool)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn delete_short_watch_records(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    if edits_sync(&app).await {
        let shorts = watch_history::short_video_ids(&pool)
            .await
            .map_err(ErrorResponse::from)?;
        note_sync_failure(local_edits::record_watch_deletions(&pool, shorts).await);
        push_soon(&app);
    }
    watch_history::delete_short_watch_records(&pool)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn clear_watch_history(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    if edits_sync(&app).await {
        note_sync_failure(local_edits::record_watch_deletion(&pool, None).await);
        push_soon(&app);
    }
    watch_history::clear_watch_history(&pool)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn reset_app_data(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    if syncs_link(&app).await {
        leave_if_linked(&app).await.map_err(|e| linked_err(&e))?;
    }
    reset_local_data(&pool, edits_sync(&app).await)
        .await
        .map_err(|e| linked_err(&e))
}

#[tauri::command]
pub async fn get_setting(
    key: String,
    pool: State<'_, SqlitePool>,
) -> Result<Option<String>, ErrorResponse> {
    settings::get_setting(&pool, &key)
        .await
        .map_err(ErrorResponse::from)
}

#[tauri::command]
pub async fn set_setting(
    app: AppHandle,
    key: String,
    value: String,
    pool: State<'_, SqlitePool>,
) -> Result<(), ErrorResponse> {
    if edits_sync(&app).await {
        note_sync_failure(local_edits::record_blob_write(&pool, &key, &value).await);
        if local_edits::is_collection_setting(&key) {
            push_soon(&app);
        }
    }
    let previous = settings::get_setting(&pool, &key).await.ok().flatten();
    settings::set_setting(&pool, &key, &value)
        .await
        .map_err(ErrorResponse::from)?;
    apply_backend_setting(&key, Some(&value));
    if previous.as_deref() != Some(value.as_str()) {
        after_backend_setting_changed(&app, &key, &value);
    }
    Ok(())
}

/// What a changed setting leaves out of date. Home's searches and chips were asked for in the old
/// country. A visitor identity carries the country of the network it was made on, so a new proxy
/// route starts a new one.
fn after_backend_setting_changed(app: &AppHandle, key: &str, value: &str) {
    if key == app_icon::SETTING_KEY {
        app_icon::apply(app, Some(value));
    } else if key == locale::CONTENT_COUNTRY_SETTING {
        app.state::<crate::services::home_feed::HomeFeedService>()
            .forget_country_pages();
    } else if app_proxy::changes_route(key) {
        app.state::<std::sync::Arc<crate::api::innertube::InnertubeClient>>()
            .reset_visitor_identity();
        tracing::info!(key, "visitor identity reset after a proxy change");
    }
}

/// Settings the backend acts on itself, applied at startup and whenever saved.
pub(crate) const BACKEND_SETTINGS: [&str; 15] = [
    remote_decoder::SETTING_KEY,
    audio_preference::STABLE_VOLUME_SETTING,
    locale::CONTENT_LANGUAGE_SETTING,
    locale::CONTENT_COUNTRY_SETTING,
    app_proxy::ENABLED_SETTING,
    app_proxy::TYPE_SETTING,
    app_proxy::HOST_SETTING,
    app_proxy::PORT_SETTING,
    app_proxy::USERNAME_SETTING,
    app_proxy::PASSWORD_SETTING,
    ip_family::PREFER_IPV4_SETTING,
    ip_family::ENCRYPTED_DNS_SETTING,
    crate::titles::tmdb::TOKEN_SETTING,
    crate::titles::content_filter::SHOW_ADULT_SETTING,
    crate::titles::content_filter::MAX_RATING_SETTING,
];

pub(crate) fn apply_backend_setting(key: &str, value: Option<&str>) {
    if app_proxy::apply_setting(key, value)
        || ip_family::apply_setting(key, value)
        || crate::titles::tmdb::apply_setting(key, value)
        || crate::titles::content_filter::apply_setting(key, value)
    {
        return;
    }
    #[cfg(feature = "media-ext")]
    if crate::media_ext::dns::apply_setting(key, value) {
        return;
    }
    let enabled = value.is_some_and(|value| value.eq_ignore_ascii_case("true"));
    if key == remote_decoder::SETTING_KEY {
        // On unless turned off, as on Flow for Android: it is the only way past a walled visitor.
        remote_decoder::set_enabled(value.is_none_or(|value| value.eq_ignore_ascii_case("true")));
    } else if key == audio_preference::STABLE_VOLUME_SETTING {
        audio_preference::set_stable_volume(enabled);
    } else if key == locale::CONTENT_LANGUAGE_SETTING {
        locale::set_content_language(value);
    } else if key == locale::CONTENT_COUNTRY_SETTING {
        locale::set_content_country(value);
    }
}

/// Only a profile that syncs records its edits for sync. Sync bookkeeping never blocks the user's own change; the worst case is that this one edit
/// syncs the way it did before this was recorded (a deletion a peer may undo).
fn note_sync_failure(result: Result<(), SyncError>) {
    if let Err(e) = result {
        tracing::warn!(target: "flow::sync::changes", error = %e, "could not record a local edit for sync");
    }
}

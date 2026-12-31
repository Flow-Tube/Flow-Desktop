//! Backup/restore commands: full-fidelity export/import that reuses the Flow Local Sync
//! collection serialization ([`crate::sync::export`]) and the atomic CRDT apply pipeline
//! ([`crate::sync::apply`]). A backup file therefore round-trips through the exact wire
//! representation the sync test suite already covers, instead of a second ad hoc format.
//!
//! The desktop's flat `subscriptions` settings blob (the channel list the frontend store
//! uses) is not covered by any sync collection — `Collection::Subscriptions` carries only
//! the channel *groups* — so backups carry it as the extra `subscription_channels` entry
//! and imports union-merge it by channel id.

use serde::Serialize;
use serde_json::Value;
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, State};

use crate::errors::{AppError, ErrorResponse};
use crate::music_brain::store::MusicBrainStore;
use crate::recap;
use crate::recap::model::RecapBackup;
use crate::services::profile_service::{MasterManifest, ProfileService, RestoreTarget};
use crate::services::recommendation_service::RecommendationService;
use crate::sync::apply;
use crate::sync::canonical::{
    Collection, FlowNeuroBrainSnapshot, Like, MusicBrainSnapshot, Note, Playlist, SettingEntry,
    SubscribedChannel, SubscriptionGroup, WatchHistoryRecord, WatchTimeRecord,
};
use crate::sync::codec;
use crate::sync::error::SyncError;
use crate::sync::export;
use crate::sync::ledger;
use crate::sync::protocol::StagedCollection;

/// Extra backup entry (not a sync collection): the frontend's flat subscribed-channel list.
pub const SUBSCRIPTION_CHANNELS_KEY: &str = "subscription_channels";
const SUBSCRIPTIONS_SETTING_KEY: &str = "subscriptions";
/// Extra master-backup entry (not a sync collection): the recap ledger, in a one-item array
/// because importers keep only arrays. As on Android, it never travels by sync.
pub const RECAP_STATS_ENTRY: &str = "recap_stats";
/// Extra master-backup entry: the Movies & TV tracker, in a one-item array like the ledger. It
/// never travels by sync, and Flow for Android skips it.
pub const TITLES_TRACKER_ENTRY: &str = "titles_tracker";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupExport {
    pub device_id: String,
    pub scope: String,
    /// One entry per exported collection, keyed by the sync wire key (`watch_history`, …),
    /// each an array of canonical records; plus `subscription_channels`.
    pub collections: serde_json::Map<String, Value>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionImportSummary {
    pub collection: String,
    pub added: u64,
    pub updated: u64,
    pub skipped: u64,
    pub tombstoned: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub collections: Vec<CollectionImportSummary>,
}

fn recap_err(e: &AppError) -> SyncError {
    SyncError::Protocol(format!("recap ledger: {e}"))
}

pub(crate) fn sync_err(e: SyncError) -> ErrorResponse {
    ErrorResponse {
        message: e.to_string(),
        kind: "sync".to_string(),
        starts_at_ms: None,
    }
}

/// Map a backup scope to the sync collections it covers. `None` for an unknown scope.
fn scope_collections(scope: &str) -> Option<Vec<Collection>> {
    match scope {
        "BRAIN" => Some(vec![Collection::FlowNeuroBrain, Collection::MusicBrain]),
        "APP_DATA" => Some(vec![
            Collection::Playlists,
            Collection::Likes,
            Collection::Settings,
            Collection::Subscriptions,
            Collection::SubscribedChannels,
            Collection::Notes,
        ]),
        "MASTER" => Some(Collection::ALL.to_vec()),
        _ => None,
    }
}

fn scope_includes_channel_list(scope: &str) -> bool {
    matches!(scope, "APP_DATA" | "MASTER")
}

fn ndjson_to_values(ndjson: &[u8]) -> Result<Vec<Value>, SyncError> {
    ndjson
        .split(|&b| b == b'\n')
        .filter(|l| !l.is_empty())
        .map(|line| serde_json::from_slice::<Value>(line).map_err(SyncError::from))
        .collect()
}

/// Serialize records back to the canonical NDJSON the apply pipeline expects. Re-serializing
/// through `Value` reproduces the exporter's byte-exact lines (sorted keys, compact).
fn values_to_ndjson(values: &[Value]) -> Vec<u8> {
    let lines: Vec<Vec<u8>> = values
        .iter()
        .filter_map(|v| serde_json::to_vec(v).ok())
        .collect();
    lines.join(&b'\n')
}

/// Keep only records that parse as the collection's canonical type **and** carry a non-empty
/// record identity (the canonical structs are `#[serde(default)]`, so any object "parses"),
/// so one malformed record in a hand-edited file skips that record instead of failing (or
/// polluting) the whole atomic apply.
fn filter_parseable(collection: Collection, values: &[Value]) -> (Vec<Value>, u64) {
    fn ok<T: serde::de::DeserializeOwned>(v: &Value, identity: impl Fn(&T) -> bool) -> bool {
        serde_json::from_value::<T>(v.clone()).is_ok_and(|r| identity(&r))
    }
    let parses = |v: &Value| match collection {
        Collection::WatchHistory => ok::<WatchHistoryRecord>(v, |r| !r.video_id.is_empty()),
        Collection::Likes => ok::<Like>(v, |l| !l.id.is_empty()),
        Collection::Playlists => ok::<Playlist>(v, |p| !p.sync_id.is_empty()),
        Collection::Settings => ok::<SettingEntry>(v, |s| !s.key.is_empty()),
        Collection::FlowNeuroBrain => ok::<FlowNeuroBrainSnapshot>(v, |s| !s.device_id.is_empty()),
        Collection::MusicBrain => ok::<MusicBrainSnapshot>(v, |s| !s.device_id.is_empty()),
        Collection::Subscriptions => ok::<SubscriptionGroup>(v, |g| !g.name.is_empty()),
        Collection::SubscribedChannels => ok::<SubscribedChannel>(v, |c| !c.channel_id.is_empty()),
        Collection::Notes => ok::<Note>(v, |n| !n.id.is_empty()),
        Collection::WatchTime => ok::<WatchTimeRecord>(v, |d| !d.ledger.is_empty()),
    };
    let kept: Vec<Value> = values.iter().filter(|v| parses(v)).cloned().collect();
    let dropped = (values.len() - kept.len()) as u64;
    (kept, dropped)
}

pub(crate) async fn get_setting_value(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<String>, SyncError> {
    Ok(
        sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = ?")
            .bind(key)
            .fetch_optional(pool)
            .await?,
    )
}

async fn set_setting_value(pool: &SqlitePool, key: &str, value: &str) -> Result<(), SyncError> {
    sqlx::query(
        "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(key)
    .bind(value)
    .bind(chrono::Utc::now().to_rfc3339())
    .execute(pool)
    .await?;
    Ok(())
}

/// Build the backup payload for `scope`. Callers must flush the resident brains first (the
/// commands below do) so the freshest learning is exported.
pub async fn export_backup(pool: &SqlitePool, scope: &str) -> Result<BackupExport, SyncError> {
    let collections = scope_collections(scope)
        .ok_or_else(|| SyncError::Protocol(format!("unknown backup scope: {scope}")))?;
    let device_id = ledger::get_or_create_device_id(pool).await?;
    let outgoing = export::export_for_backup(pool, &device_id, &collections).await?;

    let mut map = serde_json::Map::new();
    for oc in outgoing {
        map.insert(
            oc.collection.key().to_string(),
            Value::Array(ndjson_to_values(&oc.ndjson)?),
        );
    }

    if scope_includes_channel_list(scope) {
        if let Some(raw) = get_setting_value(pool, SUBSCRIPTIONS_SETTING_KEY).await? {
            if let Ok(parsed @ Value::Array(_)) = serde_json::from_str::<Value>(&raw) {
                map.insert(SUBSCRIPTION_CHANNELS_KEY.to_string(), parsed);
            }
        }
    }

    if scope == "MASTER" {
        let ledger = recap::store::export(pool)
            .await
            .map_err(|e| recap_err(&e))?;
        map.insert(
            RECAP_STATS_ENTRY.to_string(),
            Value::Array(vec![serde_json::to_value(ledger)?]),
        );
        let tracker = crate::titles::backup::export(pool)
            .await
            .map_err(|e| SyncError::Protocol(format!("titles tracker: {e}")))?;
        if !tracker.is_empty() {
            map.insert(
                TITLES_TRACKER_ENTRY.to_string(),
                Value::Array(vec![serde_json::to_value(tracker)?]),
            );
        }
    }

    Ok(BackupExport {
        device_id,
        scope: scope.to_string(),
        collections: map,
    })
}

fn merge_channel_list(local: &mut Vec<Value>, incoming: &[Value]) -> CollectionImportSummary {
    let mut summary = CollectionImportSummary {
        collection: SUBSCRIPTION_CHANNELS_KEY.to_string(),
        ..Default::default()
    };
    let channel_id = |v: &Value| -> Option<String> {
        v.get("id")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    let mut existing: std::collections::BTreeSet<String> =
        local.iter().filter_map(&channel_id).collect();

    for record in incoming {
        if let Some(id) = channel_id(record)
            && existing.insert(id)
        {
            local.push(record.clone());
            summary.added += 1;
        } else {
            summary.skipped += 1;
        }
    }
    summary
}

/// Union-merge the flat subscribed-channel list by channel `id` (local entries win).
async fn import_channel_list(
    pool: &SqlitePool,
    incoming: &[Value],
) -> Result<CollectionImportSummary, SyncError> {
    let mut local: Vec<Value> = match get_setting_value(pool, SUBSCRIPTIONS_SETTING_KEY).await? {
        Some(raw) => serde_json::from_str::<Vec<Value>>(&raw).unwrap_or_default(),
        None => Vec::new(),
    };
    let summary = merge_channel_list(&mut local, incoming);

    if summary.added > 0 {
        set_setting_value(
            pool,
            SUBSCRIPTIONS_SETTING_KEY,
            &serde_json::to_string(&local)?,
        )
        .await?;
    }
    Ok(summary)
}

/// Restore a backup payload: stage every recognized collection and run it through the sync
/// apply pipeline (atomic CRDT merge), then union-merge the flat channel list. Unknown keys
/// are ignored and malformed records are skipped, so partial or hand-edited files degrade
/// gracefully instead of failing the restore.
pub async fn import_backup(pool: &SqlitePool, payload: &Value) -> Result<ImportSummary, SyncError> {
    let collections = payload
        .get("collections")
        .and_then(Value::as_object)
        .or_else(|| payload.as_object())
        .ok_or_else(|| SyncError::Protocol("backup payload is not a JSON object".into()))?;

    let mut staged = Vec::new();
    let mut dropped_by_key: Vec<(String, u64)> = Vec::new();
    for collection in Collection::ALL {
        let Some(Value::Array(records)) = collections.get(collection.key()) else {
            continue;
        };
        let (kept, dropped) = filter_parseable(collection, records);
        if dropped > 0 {
            dropped_by_key.push((collection.key().to_string(), dropped));
        }
        if kept.is_empty() {
            continue;
        }
        let ndjson = values_to_ndjson(&kept);
        let hash = codec::sha256_hex(&ndjson);
        staged.push(StagedCollection {
            collection,
            record_count: kept.len() as u64,
            ndjson,
            hash,
        });
    }

    let device_id = ledger::get_or_create_device_id(pool).await?;
    let mut summary = ImportSummary::default();

    if !staged.is_empty() {
        // A unique per-import peer id keeps the sync_log idempotency guard from silently
        // skipping a deliberate re-restore (e.g. restore, clear data, restore again).
        let peer_id = format!(
            "{}{}",
            apply::BACKUP_RESTORE_PEER_PREFIX,
            chrono::Utc::now().timestamp_millis().max(0)
        );
        let report = apply::apply_payload(pool, &device_id, &peer_id, &staged).await?;
        for stat in report.stats {
            summary.collections.push(CollectionImportSummary {
                collection: stat.collection_key,
                added: stat.added,
                updated: stat.updated,
                skipped: stat.skipped,
                tombstoned: stat.tombstoned,
            });
        }
    }

    for (key, dropped) in dropped_by_key {
        match summary.collections.iter_mut().find(|s| s.collection == key) {
            Some(entry) => entry.skipped += dropped,
            None => summary.collections.push(CollectionImportSummary {
                collection: key,
                skipped: dropped,
                ..Default::default()
            }),
        }
    }

    if let Some(Value::Array(channels)) = collections.get(SUBSCRIPTION_CHANNELS_KEY) {
        summary
            .collections
            .push(import_channel_list(pool, channels).await?);
    }

    if let Some(Value::Array(ledgers)) = collections.get(RECAP_STATS_ENTRY) {
        // A file with no readable ledger leaves this device's own in place.
        if let Some(backup) = ledgers
            .first()
            .and_then(|value| serde_json::from_value::<RecapBackup>(value.clone()).ok())
        {
            let months =
                recap::store::restore(pool, &backup, chrono::Utc::now().timestamp_millis())
                    .await
                    .map_err(|e| recap_err(&e))?;
            summary.collections.push(CollectionImportSummary {
                collection: RECAP_STATS_ENTRY.to_string(),
                added: months,
                ..Default::default()
            });
        }
    }

    if let Some(Value::Array(trackers)) = collections.get(TITLES_TRACKER_ENTRY) {
        // A file with no readable tracker leaves this profile's own in place.
        if let Some(backup) = trackers.first().and_then(|value| {
            serde_json::from_value::<crate::titles::backup::TrackerBackup>(value.clone()).ok()
        }) {
            let restored = crate::titles::backup::restore(pool, &backup)
                .await
                .map_err(|e| SyncError::Protocol(format!("titles tracker: {e}")))?;
            summary.collections.push(CollectionImportSummary {
                collection: TITLES_TRACKER_ENTRY.to_string(),
                added: restored.total(),
                ..Default::default()
            });
        }
    }

    Ok(summary)
}

// Mirror the sync session's flush/reload choreography: flush the resident brains so the
// export/merge sees the freshest learning, and reload them after a merge wrote the DB so
// the next debounced flush can't clobber the merged result. An import holds the video
// brain's saves in between, so its background save cannot land mid-merge either.
pub(crate) async fn flush_brains(app: &AppHandle, hold: bool) {
    if let Some(svc) = app.try_state::<RecommendationService>() {
        let flushed = if hold {
            svc.flush_and_hold_brain().await
        } else {
            svc.flush_brain().await
        };
        if let Err(e) = flushed {
            tracing::warn!(%e, "[backup] flush flow_neuro brain failed");
        }
    }
    if let Some(store) = app.try_state::<std::sync::Arc<MusicBrainStore>>() {
        if let Err(e) = store.flush().await {
            tracing::warn!(%e, "[backup] flush music brain failed");
        }
    }
}

async fn reload_brains(app: &AppHandle) {
    if let Some(svc) = app.try_state::<RecommendationService>() {
        if let Err(e) = svc.reload_brain().await {
            tracing::warn!(%e, "[backup] reload flow_neuro brain failed");
        }
    }
    if let Some(store) = app.try_state::<std::sync::Arc<MusicBrainStore>>() {
        if let Err(e) = store.reload().await {
            tracing::warn!(%e, "[backup] reload music brain failed");
        }
    }
}

#[tauri::command]
pub async fn export_backup_data(
    scope: String,
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> Result<BackupExport, ErrorResponse> {
    if scope_collections(&scope).is_none() {
        return Err(AppError::Validation(format!("unknown backup scope: {scope}")).into());
    }
    flush_brains(&app, false).await;
    export_backup(&pool, &scope).await.map_err(sync_err)
}

pub(crate) async fn raw_settings(
    pool: &SqlitePool,
    keys: &[String],
    with_device_keys: bool,
) -> Result<std::collections::HashMap<String, String>, SyncError> {
    let mut settings = std::collections::HashMap::new();
    for key in keys {
        // Device settings travel once, in Default's part, where older builds read them.
        if !with_device_keys && crate::profiles::device_keys::is_device_key(key) {
            continue;
        }
        if crate::backup::is_never_backed_up(key) {
            continue;
        }
        if let Some(value) = get_setting_value(pool, key).await? {
            settings.insert(key.clone(), value);
        }
    }
    Ok(settings)
}

/// Adds a master backup's profiles to the registry; see `ProfileService::restore_master`.
#[tauri::command]
pub async fn profiles_restore_master(
    manifest: MasterManifest,
    avatars: std::collections::HashMap<String, String>,
    profiles: State<'_, ProfileService>,
) -> Result<Vec<RestoreTarget>, ErrorResponse> {
    profiles
        .restore_master(manifest, avatars)
        .await
        .map_err(ErrorResponse::from)
}

/// Restores one profile's part of a master backup into that profile while it isn't running.
/// Settings arrive already validated by the frontend; device settings only land in Default.
#[tauri::command]
pub async fn import_profile_backup(
    id: String,
    payload: Value,
    settings: std::collections::HashMap<String, String>,
    profiles: State<'_, ProfileService>,
) -> Result<ImportSummary, ErrorResponse> {
    if id == profiles.running_profile_id().map_err(ErrorResponse::from)? {
        return Err(AppError::Validation(
            "the running profile restores through import_backup_data".into(),
        )
        .into());
    }
    let (closed, is_default) = profiles
        .open_closed(&id)
        .await
        .map_err(ErrorResponse::from)?;
    let restored = async {
        let summary = import_backup(&closed, &payload).await?;
        for (key, value) in &settings {
            if is_default || !crate::profiles::device_keys::is_device_key(key) {
                set_setting_value(&closed, key, value).await?;
            }
        }
        Ok::<_, SyncError>(summary)
    }
    .await;
    closed.close().await;
    restored.map_err(sync_err)
}

#[tauri::command]
pub async fn import_backup_data(
    payload: Value,
    app: AppHandle,
    pool: State<'_, SqlitePool>,
) -> Result<ImportSummary, ErrorResponse> {
    flush_brains(&app, true).await;
    let imported = import_backup(&pool, &payload).await;
    // Also after a failed import, which releases the held brain.
    reload_brains(&app).await;
    imported.map_err(sync_err)
}

// The pool-backed round-trip tests live in `tests/backup_roundtrip.rs` (the same integration
// harness as `tests/sync_*.rs`); only the pure scope mapping is unit-tested here.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_mapping_matches_the_selector() {
        assert_eq!(
            scope_collections("BRAIN").unwrap(),
            vec![Collection::FlowNeuroBrain, Collection::MusicBrain]
        );
        let app_data = scope_collections("APP_DATA").unwrap();
        assert!(app_data.contains(&Collection::Settings));
        assert!(app_data.contains(&Collection::Likes));
        assert!(app_data.contains(&Collection::Subscriptions));
        assert!(app_data.contains(&Collection::Playlists));
        assert!(app_data.contains(&Collection::Notes));
        assert!(!app_data.contains(&Collection::WatchHistory));
        assert_eq!(
            scope_collections("MASTER").unwrap().len(),
            Collection::ALL.len()
        );
        assert!(scope_collections("bogus").is_none());
        assert!(scope_includes_channel_list("MASTER"));
        assert!(scope_includes_channel_list("APP_DATA"));
        assert!(!scope_includes_channel_list("BRAIN"));
    }

    #[test]
    fn merge_channel_list_deduplicates_within_incoming_batch() {
        let mut local = vec![serde_json::json!({ "id": "UC_existing", "name": "Existing" })];
        let incoming = vec![
            serde_json::json!({ "id": "UC_new", "name": "New First" }),
            serde_json::json!({ "id": "UC_new", "name": "New Duplicate" }),
            serde_json::json!({ "id": "UC_existing", "name": "Existing Duplicate" }),
            serde_json::json!({ "id": "", "name": "Empty ID" }),
        ];
        let summary = merge_channel_list(&mut local, &incoming);
        assert_eq!(summary.collection, SUBSCRIPTION_CHANNELS_KEY);
        assert_eq!(summary.added, 1);
        assert_eq!(summary.skipped, 3);
        let ids: Vec<&str> = local
            .iter()
            .filter_map(|v| v.get("id").and_then(Value::as_str))
            .collect();
        assert_eq!(ids, vec!["UC_existing", "UC_new"]);
    }
}

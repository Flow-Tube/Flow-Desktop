//! Reset: puts the running profile back to a fresh start, keeping what the whole install shares.
//! With only Default left there is nobody to share with, so the reset takes the whole install
//! back to a fresh one instead. The wipe runs at the next start, before the recommendation
//! brains load: the running brains write themselves back every few seconds and on exit, so a
//! wipe done while they run is undone.

use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::ActiveProfile;
use super::device_keys::is_device_key;
use super::local_state;
use crate::errors::AppResult;

/// Tables that hold one profile's own data. Every table a migration creates is in exactly one of
/// this list, [`DOWNLOAD_TABLES`], [`SOURCE_TABLES`], [`SYNC_TABLES`] and [`KEPT_TABLES`]; a test
/// enforces it, so a new table can't escape a reset.
pub const PROFILE_TABLES: [&str; 55] = [
    "watch_history",
    "recommendation_events",
    "notes",
    "recap_months",
    "recap_known",
    "recap_state",
    "recap_ledger",
    "linked_watch_time",
    "local_media_plays",
    "music_queue_state",
    "music_resume_positions",
    "video_queue_videos",
    "video_queues",
    "sync_changes",
    "sync_log",
    "sync_peers",
    "notifications",
    "subscription_watermarks",
    "subscription_uploads",
    "neuro_channel_categories",
    "neuro_cowatch_sources",
    "neuro_content_topics",
    "home_feed_cache",
    "home_channel_memory",
    "home_neighbour_channels",
    "known_shorts",
    "unplayable_videos",
    "seen_videos",
    "own_lyrics",
    "video_kind_checks",
    "scrobble_queue",
    "scrobble_loves",
    "scrobble_accounts",
    "scrobble_keychain_state",
    "video_cache",
    "dearrow_cache",
    "music_home_sections",
    "music_home_chips",
    "music_home_typed_cache",
    "music_content_cache",
    "music_content_entities",
    "music_content_edges",
    "titles_cache",
    "title_library",
    "title_progress",
    "title_diary",
    "title_lists",
    "title_list_items",
    "title_local_matches",
    "title_poster_choice",
    "title_air_notified",
    "title_imports",
    "title_import_changes",
    "title_facts",
    // Settings are split row by row, see `keeps_setting`.
    "settings",
];

/// Downloads the whole install shares. Only an app reset with "delete downloads" empties them.
pub const DOWNLOAD_TABLES: [&str; 5] = [
    "downloads",
    "download_collections",
    "download_jobs",
    "title_downloads",
    "title_download_jobs",
];

/// Media sources, add-ons and local media folders, emptied by an app reset.
pub const SOURCE_TABLES: [&str; 7] = [
    "ext_repo",
    "ext_installed",
    "ext_stats",
    "stremio_addon",
    "local_media_folders",
    "local_media_files",
    "local_media_subtitle_picks",
];

/// The install's sync identity and group, emptied by an app reset so the device pairs as new.
pub const SYNC_TABLES: [&str; 23] = [
    "sync_identity",
    "sync2_group",
    "sync2_roster",
    "sync2_roster_pins",
    "sync2_streams",
    "sync2_sent",
    "sync2_sent_links",
    "sync2_profile_links",
    "sync2_kept",
    "sync2_profiles",
    "sync2_floors",
    "sync2_reading",
    "sync2_snapshots",
    "sync2_acks",
    "sync2_manifests",
    "sync2_links",
    "sync2_collected",
    "sync2_held_roster",
    "sync2_held_keys",
    "sync2_held_objects",
    "sync2_pending",
    "sync2_live_seen",
    "sync2_consent",
];

/// Never emptied.
pub const KEPT_TABLES: [&str; 1] = ["_sqlx_migrations"];

/// Settings even an app reset keeps: a nightly install stays on nightly, and the donation prompt
/// doesn't come back on the first day.
const APP_RESET_KEEPS_SETTINGS: [&str; 4] = [
    "updater_preferences",
    "donation_first_launch_time",
    "donation_prompt_last_shown_time",
    "donation_prompt_disabled",
];

/// Folders under the app data root that an app reset removes: shared caches and stores.
const APP_RESET_FOLDERS: [&str; 3] = [
    "lyrics",
    crate::ai_list::store::DIRECTORY,
    "profile_avatars",
];

/// A settings row the reset leaves alone: device settings, the sync group's own rows and the
/// install's sync device id.
fn keeps_setting(scope: ResetScope, key: &str) -> bool {
    match scope {
        ResetScope::Profile => {
            is_device_key(key)
                || key.starts_with("sync2_")
                || key == crate::sync::identity::DEVICE_ID_SETTING_KEY
        }
        ResetScope::App => APP_RESET_KEEPS_SETTINGS.contains(&key),
    }
}

/// What a reset covers: the running profile, or the whole install when only Default is left.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResetScope {
    #[default]
    Profile,
    App,
}

impl ResetScope {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Profile => "profile",
            Self::App => "app",
        }
    }
}

/// A reset waiting for its profile's next start. The token tells the windows of that start to
/// clear the profile's web storage once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingReset {
    pub profile: String,
    pub token: String,
    #[serde(default)]
    pub scope: ResetScope,
    /// App reset only: delete the downloaded files and their rows too.
    #[serde(default)]
    pub delete_downloads: bool,
}

/// Marks the running profile for a reset at its next start.
pub fn request(
    app_data_dir: &Path,
    active: &ActiveProfile,
    scope: ResetScope,
    delete_downloads: bool,
) -> PendingReset {
    let pending = PendingReset {
        profile: active.id.clone(),
        token: uuid::Uuid::new_v4().to_string(),
        scope,
        delete_downloads: scope == ResetScope::App && delete_downloads,
    };
    local_state::update(app_data_dir, |state| {
        state.pending_reset = Some(pending.clone());
        if scope == ResetScope::App {
            state.cache = crate::cache_usage::CacheLocalState {
                artwork_clear_pending: true,
                ..Default::default()
            };
        }
    });
    pending
}

/// App reset: Default goes back to no name, colour or photo, and the launch question to on.
pub fn forget_default_look(state: &mut super::registry::RegistryState) {
    let default_id = state.default_id().to_string();
    if let Some(profile) = state.profiles.iter_mut().find(|p| p.id == default_id) {
        profile.name.clear();
        profile.color_key.clear();
        profile.avatar = super::registry::ProfileAvatar::default();
    }
    state.ask_whos_watching = true;
}

/// App reset: removes the shared caches and stores kept as folders.
pub fn forget_app_folders(app_data_dir: &Path) {
    for folder in APP_RESET_FOLDERS {
        match std::fs::remove_dir_all(app_data_dir.join(folder)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                tracing::warn!(%error, folder, "could not remove a folder for the app reset");
            }
            _ => {}
        }
    }
}

/// The reset waiting for this start, if it is for the profile now running.
pub fn pending_for(app_data_dir: &Path, active: &ActiveProfile) -> Option<PendingReset> {
    local_state::read(app_data_dir)
        .pending_reset
        .filter(|pending| pending.profile == active.id)
}

/// Clears the marker whatever the wipe did, so a wipe that fails can't run on every start.
pub fn finish(app_data_dir: &Path) {
    local_state::update(app_data_dir, |state| state.pending_reset = None);
}

/// A fresh visitor identity, so YouTube's side of the profile starts over too.
pub fn forget_visitor_identity(profile_root: &Path) {
    match std::fs::remove_file(profile_root.join("visitor_identity.json")) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            tracing::warn!(%error, "could not remove the visitor identity of a reset profile");
        }
        _ => {}
    }
}

/// The tables a reset empties, apart from `settings`.
fn tables_to_empty(scope: ResetScope, delete_downloads: bool) -> Vec<&'static str> {
    let mut tables: Vec<&str> = PROFILE_TABLES
        .into_iter()
        .filter(|table| *table != "settings")
        .collect();
    if scope == ResetScope::App {
        tables.extend(SOURCE_TABLES);
        tables.extend(SYNC_TABLES);
        if delete_downloads {
            tables.extend(DOWNLOAD_TABLES);
        }
    }
    tables
}

/// Deletes every downloaded file the install knows about, before an app reset drops the rows.
pub async fn remove_downloaded_files(pool: &SqlitePool) -> AppResult<()> {
    for record in crate::db::downloads::list_downloads(pool).await? {
        crate::commands::downloads::remove_download_files(&record).await;
    }
    for record in crate::db::title_downloads::list(pool).await? {
        crate::media_ext::download::manager::remove_files(&record).await;
    }
    Ok(())
}

/// Empties every table the reset covers in one transaction, so a failure leaves the data as it
/// was.
pub async fn wipe(pool: &SqlitePool, scope: ResetScope, delete_downloads: bool) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for table in tables_to_empty(scope, delete_downloads) {
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table}")))
            .execute(&mut *tx)
            .await?;
    }
    let keys: Vec<String> = sqlx::query_scalar("SELECT key FROM settings")
        .fetch_all(&mut *tx)
        .await?;
    for key in keys.into_iter().filter(|key| !keeps_setting(scope, key)) {
        sqlx::query("DELETE FROM settings WHERE key = ?")
            .bind(key)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// What this start's reset did, for the window to say once.
#[derive(Default)]
pub struct ResetOutcome(Mutex<Option<&'static str>>);

impl ResetOutcome {
    pub fn new(outcome: Option<&'static str>) -> Self {
        Self(Mutex::new(outcome))
    }

    /// "done" or "failed" once after a reset, then nothing.
    pub fn take(&self) -> Option<&'static str> {
        self.0.lock().expect("reset outcome lock").take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::local_media::tests::memory_pool;

    async fn count(pool: &SqlitePool, sql: &'static str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn every_table_is_in_exactly_one_list() {
        let pool = memory_pool().await;
        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let lists: [&[&str]; 5] = [
            &PROFILE_TABLES,
            &DOWNLOAD_TABLES,
            &SOURCE_TABLES,
            &SYNC_TABLES,
            &KEPT_TABLES,
        ];
        for table in &tables {
            let listed = lists
                .iter()
                .filter(|list| list.contains(&table.as_str()))
                .count();
            assert_eq!(
                listed, 1,
                "{table} must be listed in exactly one reset table list"
            );
        }
        for table in lists.iter().flat_map(|list| list.iter()) {
            assert!(
                tables.iter().any(|name| name == table),
                "{table} no longer exists"
            );
        }
    }

    async fn seeded_pool() -> SqlitePool {
        let pool = memory_pool().await;
        for (key, value) in [
            ("user_neuro_brain", "{\"hasCompletedOnboarding\":true}"),
            ("subscriptions", "[{\"id\":\"UC1\"}]"),
            ("download_location", "/Videos"),
            ("sync2_stopped", "1"),
            ("sync_device_id", "device-1"),
            ("sync_neuro_baseline", "{}"),
            ("default_download_quality", "auto"),
            ("trending_region", "AR"),
            ("updater_preferences", "{}"),
            ("donation_prompt_disabled", "true"),
        ] {
            crate::db::settings::set_setting(&pool, key, value)
                .await
                .unwrap();
        }
        sqlx::query("INSERT INTO watch_history (video_id, title, watch_date) VALUES ('v1', 't', '2026-12-05')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO local_media_folders (path, role, added_ms) VALUES ('/m', 'include', 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO downloads (video_id, title, media_kind, file_path) VALUES ('v1', 't', 'video', '/nowhere/v1.mp4')",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    async fn kept_settings(pool: &SqlitePool) -> Vec<String> {
        let mut kept: Vec<String> = sqlx::query_scalar("SELECT key FROM settings")
            .fetch_all(pool)
            .await
            .unwrap();
        kept.sort();
        kept
    }

    #[tokio::test]
    async fn a_profile_reset_keeps_what_the_install_shares() {
        let pool = seeded_pool().await;
        wipe(&pool, ResetScope::Profile, true).await.unwrap();

        assert_eq!(count(&pool, "SELECT COUNT(*) FROM watch_history").await, 0);
        assert_eq!(
            count(&pool, "SELECT COUNT(*) FROM local_media_folders").await,
            1
        );
        assert_eq!(count(&pool, "SELECT COUNT(*) FROM downloads").await, 1);
        assert_eq!(
            kept_settings(&pool).await,
            [
                "default_download_quality",
                "donation_prompt_disabled",
                "download_location",
                "sync2_stopped",
                "sync_device_id",
                "trending_region",
                "updater_preferences",
            ]
        );
    }

    #[tokio::test]
    async fn an_app_reset_keeps_only_the_updater_donation_and_downloads() {
        let pool = seeded_pool().await;
        wipe(&pool, ResetScope::App, false).await.unwrap();

        assert_eq!(count(&pool, "SELECT COUNT(*) FROM watch_history").await, 0);
        assert_eq!(
            count(&pool, "SELECT COUNT(*) FROM local_media_folders").await,
            0
        );
        assert_eq!(count(&pool, "SELECT COUNT(*) FROM downloads").await, 1);
        assert_eq!(
            kept_settings(&pool).await,
            ["donation_prompt_disabled", "updater_preferences"]
        );
    }

    #[tokio::test]
    async fn an_app_reset_can_delete_the_downloads_too() {
        let pool = seeded_pool().await;
        remove_downloaded_files(&pool).await.unwrap();
        wipe(&pool, ResetScope::App, true).await.unwrap();
        assert_eq!(count(&pool, "SELECT COUNT(*) FROM downloads").await, 0);
    }

    #[test]
    fn an_old_marker_reads_as_a_profile_reset() {
        let pending: PendingReset = serde_json::from_str(r#"{"profile":"","token":"t"}"#).unwrap();
        assert_eq!(pending.scope, ResetScope::Profile);
        assert!(!pending.delete_downloads);
    }

    #[test]
    fn an_app_reset_forgets_defaults_look() {
        let mut state = super::super::registry::RegistryState::default().completed(1);
        state.profiles[0].name = "Me".into();
        state.profiles[0].color_key = "red".into();
        state.profiles[0].avatar.kind = "photo".into();
        state.ask_whos_watching = false;
        forget_default_look(&mut state);
        assert_eq!(state.profiles[0].name, "");
        assert_eq!(state.profiles[0].color_key, "");
        assert_eq!(state.profiles[0].avatar.kind, "initial");
        assert!(state.ask_whos_watching);
    }

    #[test]
    fn a_reset_waits_for_its_own_profile_and_clears_once_finished() {
        let dir = std::env::temp_dir().join(format!("flow-reset-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let study = ActiveProfile {
            id: "study".into(),
            is_default: false,
            after_switch: false,
            default_name: String::new(),
        };
        let other = ActiveProfile {
            id: "other".into(),
            ..study.clone()
        };
        let pending = request(&dir, &study, ResetScope::Profile, true);
        assert!(
            !pending.delete_downloads,
            "only an app reset deletes downloads"
        );
        assert_eq!(pending_for(&dir, &other), None);
        assert_eq!(pending_for(&dir, &study), Some(pending));
        finish(&dir);
        assert_eq!(pending_for(&dir, &study), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_outcome_is_told_once() {
        let outcome = ResetOutcome::new(Some("done"));
        assert_eq!(outcome.take(), Some("done"));
        assert_eq!(outcome.take(), None);
    }
}

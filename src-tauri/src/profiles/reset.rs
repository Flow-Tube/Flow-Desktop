//! Reset: puts the running profile back to a fresh start, keeping what the whole install shares.
//! The wipe runs at the next start, before the recommendation brains load: the running brains
//! write themselves back every few seconds and on exit, so a wipe done while they run is undone.

use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use super::ActiveProfile;
use super::device_keys::is_device_key;
use super::local_state;
use crate::errors::AppResult;

/// Tables that hold one profile's own data. Every table a migration creates is in exactly one of
/// this list and [`INSTALL_TABLES`]; a test enforces it, so a new table can't escape a reset.
pub const PROFILE_TABLES: [&str; 50] = [
    "watch_history",
    "recommendation_events",
    "notes",
    "recap_months",
    "recap_known",
    "recap_state",
    "local_media_plays",
    "music_queue_state",
    "music_resume_positions",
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

/// Tables the whole install shares, read through `db::device::pool` or the sync group.
pub const INSTALL_TABLES: [&str; 36] = [
    "downloads",
    "download_collections",
    "download_jobs",
    "title_downloads",
    "title_download_jobs",
    "ext_repo",
    "ext_installed",
    "ext_stats",
    "stremio_addon",
    "local_media_folders",
    "local_media_files",
    "local_media_subtitle_picks",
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
    "_sqlx_migrations",
];

/// A settings row the reset leaves alone: device settings, the sync group's own rows and the
/// install's sync device id.
fn keeps_setting(key: &str) -> bool {
    is_device_key(key)
        || key.starts_with("sync2_")
        || key == crate::sync::identity::DEVICE_ID_SETTING_KEY
}

/// A reset waiting for its profile's next start. The token tells the windows of that start to
/// clear the profile's web storage once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingReset {
    pub profile: String,
    pub token: String,
}

/// Marks the running profile for a reset at its next start.
pub fn request(app_data_dir: &Path, active: &ActiveProfile) -> PendingReset {
    let pending = PendingReset {
        profile: active.id.clone(),
        token: uuid::Uuid::new_v4().to_string(),
    };
    local_state::update(app_data_dir, |state| {
        state.pending_reset = Some(pending.clone());
    });
    pending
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

/// Empties every profile table in one transaction, so a failure leaves the profile as it was.
pub async fn wipe(pool: &SqlitePool) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    for table in PROFILE_TABLES {
        if table == "settings" {
            continue;
        }
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table}")))
            .execute(&mut *tx)
            .await?;
    }
    let keys: Vec<String> = sqlx::query_scalar("SELECT key FROM settings")
        .fetch_all(&mut *tx)
        .await?;
    for key in keys.into_iter().filter(|key| !keeps_setting(key)) {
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
    async fn every_table_is_either_the_profiles_or_the_installs() {
        let pool = memory_pool().await;
        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        for table in &tables {
            let in_profile = PROFILE_TABLES.contains(&table.as_str());
            let in_install = INSTALL_TABLES.contains(&table.as_str());
            assert!(
                in_profile != in_install,
                "{table} must be listed in exactly one of PROFILE_TABLES and INSTALL_TABLES"
            );
        }
        for table in PROFILE_TABLES.iter().chain(INSTALL_TABLES.iter()) {
            assert!(
                tables.iter().any(|name| name == table),
                "{table} no longer exists"
            );
        }
    }

    #[tokio::test]
    async fn wipe_empties_the_profile_and_keeps_the_install() {
        let pool = memory_pool().await;
        for (key, value) in [
            ("user_neuro_brain", "{\"hasCompletedOnboarding\":true}"),
            ("subscriptions", "[{\"id\":\"UC1\"}]"),
            ("download_location", "/Videos"),
            ("sync2_stopped", "1"),
            ("sync_device_id", "device-1"),
            ("sync_neuro_baseline", "{}"),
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

        wipe(&pool).await.unwrap();

        assert_eq!(count(&pool, "SELECT COUNT(*) FROM watch_history").await, 0);
        assert_eq!(
            count(&pool, "SELECT COUNT(*) FROM local_media_folders").await,
            1
        );
        let mut kept: Vec<String> = sqlx::query_scalar("SELECT key FROM settings")
            .fetch_all(&pool)
            .await
            .unwrap();
        kept.sort();
        assert_eq!(
            kept,
            ["download_location", "sync2_stopped", "sync_device_id"]
        );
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
        let pending = request(&dir, &study);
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
